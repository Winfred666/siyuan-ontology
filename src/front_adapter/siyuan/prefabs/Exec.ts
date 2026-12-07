import { defineAction, type LibraryActionEvent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import type { CommandAction, CommandEvent, CommandResult, HostCapabilities } from "../../../contracts/host-capabilities";
import { showMessage } from "siyuan";

const Exec = defineAction({ name: "Exec", description: "Execute a command through the configured backend", params: z.object({
    argv: z.array(z.string()).min(1), runtime: z.string().optional(), cwd: z.string().optional(),
    stdin: z.string().optional(), stream: z.boolean().optional(),
}) });

export default Exec;

const notifyError = (message: string) => showMessage(message, 5000, "error");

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

async function commandConfig(): Promise<CommandConfig> {
    const response = await engineRequest("/plugin/private/ontology/command/config", { cache: "no-store" });
    if (!response.ok) throw new ExecutionEngineError(`Execution engine configuration is unavailable (HTTP ${response.status}).`);
    const config = await engineJSON<CommandConfig>(response);
    if (!config.endpoint) throw new ExecutionEngineError("Execution engine is not configured.");
    return config;
}

async function* commandEvents(response: Response): AsyncIterable<CommandEvent> {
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

export const exec: HostCapabilities["exec"] = async ({ runtime, cwd, argv, stdin, stream }: CommandAction) => {
    try {
        const config = await commandConfig();
        const response = await engineRequest(config.endpoint, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ runtime, cwd, argv, stdin, stream }),
        });
        if (!response.ok) {
            const result = await engineJSON<{ error?: string }>(response);
            throw new Error(result.error || `Command endpoint returned HTTP ${response.status}.`);
        }
        if (stream) return commandEvents(response);
        return await engineJSON<CommandResult>(response);
    } catch (error) {
        if (error instanceof ExecutionEngineError) notifyError(error.message);
        throw error;
    }
};

export async function onAction(event: LibraryActionEvent<{ actions: { Exec: typeof Exec } }>) {
    if (event.type !== "Exec") return;
    const result = await exec(event.params);
    let output = "";
    if ("stdout" in result) output = `${result.stdout}${result.stderr}Exit: ${result.exit_code}`;
    else for await (const part of result) {
        output += part.type === "exit" ? `Exit: ${part.exit_code}` : part.type === "error" ? part.error : part.text;
    }
    showMessage(output, 5000);
}
