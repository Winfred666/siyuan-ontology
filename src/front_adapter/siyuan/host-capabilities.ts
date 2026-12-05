import type * as FS from "node:fs";
import type * as Path from "node:path";
import type { CommandAction, CommandEvent, CommandResult, HostCapabilities } from "../../contracts/host-capabilities";

import { getNodeState, setNodeState } from "./node-state";

type Shell = { openPath(path: string): Promise<string> };

function nativeModule<T>(name: string): T {
    const host = window as Window & { require?: (name: string) => unknown };
    if (!host.require) throw new Error("Local capabilities require the SiYuan desktop app.");
    return host.require(name) as T;
}

interface CommandConfig { endpoint: string }

class ExecutionEngineError extends Error {
    constructor(message: string, readonly cause?: unknown) { super(message); }
}

async function engineRequest(url: string, options?: RequestInit): Promise<Response> {
    try { return await fetch(url, options); }
    catch (cause) { throw new ExecutionEngineError("Execution engine is unavailable.", cause); }
}

async function engineJSON<T>(response: Response): Promise<T> {
    try { return await response.json() as T; }
    catch (cause) {
        if (cause instanceof SyntaxError) throw cause;
        throw new ExecutionEngineError("Execution engine is unavailable.", cause);
    }
}

async function commandConfig(pluginName: string): Promise<CommandConfig> {
    const response = await engineRequest(`/plugin/private/${encodeURIComponent(pluginName)}/command/config`, { cache: "no-store" });
    if (!response.ok) throw new ExecutionEngineError(`Execution engine configuration is unavailable (HTTP ${response.status}).`);
    const config = await engineJSON<CommandConfig>(response);
    if (!config.endpoint) throw new ExecutionEngineError("Execution engine is not configured.");
    return config;
}

async function* commandEvents(response: Response, notifyError: (message: string) => void): AsyncIterable<CommandEvent> {
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    try {
        if (!reader) throw new ExecutionEngineError("Execution engine stream is unavailable.");
        while (true) {
            let chunk: ReadableStreamReadResult<Uint8Array>;
            try { chunk = await reader.read(); }
            catch (cause) { throw new ExecutionEngineError("Execution engine is unavailable.", cause); }
            pending += decoder.decode(chunk.value, { stream: !chunk.done });
            let boundary: RegExpExecArray | null;
            while ((boundary = /\r?\n\r?\n/.exec(pending))) {
                const frame = pending.slice(0, boundary.index);
                pending = pending.slice(boundary.index + boundary[0].length);
                const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
                    .map(line => line.slice(5).replace(/^ /, "")).join("\n");
                if (!data) continue;
                const event = JSON.parse(data) as CommandEvent;
                yield event;
                if (event.type === "exit" || event.type === "error") return;
            }
            if (chunk.done) throw new ExecutionEngineError("Execution engine stream ended before a result.");
        }
    } catch (error) {
        if (error instanceof ExecutionEngineError) notifyError(error.message);
        throw error;
    } finally {
        if (reader) {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    }
}

export function createCommandAction(pluginName: string, notifyError: (message: string) => void): HostCapabilities["exec"] {
    return async ({ runtime, cwd, argv, stdin, stream }: CommandAction) => {
        try {
            const config = await commandConfig(pluginName);
            const response = await engineRequest(config.endpoint, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ runtime, cwd, argv, stdin, stream }),
            });
            if (!response.ok) {
                const result = await engineJSON<{ error?: string }>(response);
                throw new Error(result.error || `Command endpoint returned HTTP ${response.status}.`);
            }
            if (stream) return commandEvents(response, notifyError);
            return await engineJSON<CommandResult>(response);
        } catch (error) {
            if (error instanceof ExecutionEngineError) notifyError(error.message);
            throw error;
        }
    };
}

export function createHostCapabilities(pluginName: string, notifyError: (message: string) => void): HostCapabilities {
    return Object.freeze({
        ...{ getNodeState, setNodeState },
        exec: createCommandAction(pluginName, notifyError),
        async readDir(folder) {
            const fs = nativeModule<typeof FS>("node:fs");
            const path = nativeModule<typeof Path>("node:path");
            if (!path.isAbsolute(folder)) throw new Error("Enter an absolute folder path.");
            const directory = path.normalize(folder);
            const entries = await fs.promises.readdir(directory, { withFileTypes: true });
            return entries.filter(entry => entry.isDirectory() || entry.isFile()).map(entry => ({
                name: entry.name, path: path.join(directory, entry.name), directory: entry.isDirectory(),
            })).sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
        },
        async openPath(path) {
            return nativeModule<{ shell: Shell }>("electron").shell.openPath(path);
        },
        async readDocument(id) {
            if (!/^\d{14}-[a-z0-9]{7}$/i.test(id)) throw new Error("A native document ID is required.");
            const response = await fetch("/api/export/exportMdContent", {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
            });
            if (!response.ok) throw new Error(`Could not read document (HTTP ${response.status}).`);
            const result = await response.json() as { code: number; msg: string; data?: { content?: string } };
            if (result.code !== 0) throw new Error(result.msg || "Could not read document.");
            return result.data?.content ?? null;
        },
    } satisfies HostCapabilities);
}
