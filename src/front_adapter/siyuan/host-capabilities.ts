import type * as FS from "node:fs";
import type * as Path from "node:path";
import type { HostCapabilities } from "../../contracts/host-capabilities";

type Shell = { openPath(path: string): Promise<string> };

function nativeModule<T>(name: string): T {
    const host = window as Window & { require?: (name: string) => unknown };
    if (!host.require) throw new Error("Local capabilities require the SiYuan desktop app.");
    return host.require(name) as T;
}

interface CommandConfig { endpoint: string; runtime: string; cwd: string }
interface CommandResult { stdout: string; stderr: string; exit_code: number }

class ExecutionEngineError extends Error {
    constructor(message: string, readonly cause?: unknown) { super(message); }
}

async function engineRequest(url: string, options?: RequestInit): Promise<Response> {
    try { return await fetch(url, options); }
    catch (cause) { throw new ExecutionEngineError("Execution engine is unavailable.", cause); }
}

async function commandConfig(pluginName: string): Promise<CommandConfig> {
    const response = await engineRequest(`/plugin/private/${encodeURIComponent(pluginName)}/command/config`, { cache: "no-store" });
    if (!response.ok) throw new ExecutionEngineError(`Execution engine configuration is unavailable (HTTP ${response.status}).`);
    const config = await response.json() as CommandConfig;
    if (!config.endpoint || !config.runtime || !config.cwd) throw new ExecutionEngineError("Execution engine is not configured.");
    return config;
}

export function createHostCapabilities(pluginName: string, notifyError: (message: string) => void): HostCapabilities {
    return Object.freeze({
        async exec(cmd, args, opts) {
            try {
                const config = await commandConfig(pluginName);
                const response = await engineRequest(config.endpoint, {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ runtime: config.runtime, cwd: opts?.cwd ?? config.cwd, argv: [cmd, ...args] }),
                });
                const result = await response.json() as CommandResult & { error?: string };
                if (!response.ok) throw new Error(result.error || `Command endpoint returned HTTP ${response.status}.`);
                return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exit_code };
            } catch (error) {
                if (error instanceof ExecutionEngineError) notifyError(error.message);
                throw error;
            }
        },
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
