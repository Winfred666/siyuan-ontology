import type { HostCapabilities } from "../../contracts/host-capabilities";
import type { CommandAction, CommandEvent, CommandResult } from "../../contracts/host-capabilities";

export function createCommandExecutor(notifyError: (message: string) => void) {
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

    const exec: HostCapabilities["exec"] = async ({ runtime, cwd, argv, stdin, stream }: CommandAction) => {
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

    return exec;
}
