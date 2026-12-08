import { defineAction, type LibraryActionEvent } from "@openuidev/react-lang";
import { z } from "zod/v4";

export const ExecParams = z.object({
    argv: z.array(z.string()).min(1), runtime: z.string().optional(), cwd: z.string().optional(),
    stdin: z.string().optional(), stream: z.boolean().optional(),
});
export type ExecParams = z.infer<typeof ExecParams>;
export interface ExecResult { stdout: string; stderr: string; exit_code: number }
export type ExecEvent = { type: "stdout" | "stderr"; text: string }
    | { type: "exit"; exit_code: number } | { type: "error"; error: string };

async function* commandEvents(response: Response): AsyncIterable<ExecEvent> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Execution engine stream is unavailable.");
    const decoder = new TextDecoder();
    let pending = "";
    try {
        while (true) {
            const chunk = await reader.read();
            pending += decoder.decode(chunk.value, { stream: !chunk.done });
            let boundary: RegExpExecArray | null;
            while ((boundary = /\r?\n\r?\n/.exec(pending))) {
                const frame = pending.slice(0, boundary.index);
                pending = pending.slice(boundary.index + boundary[0].length);
                const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:"))
                    .map(line => line.slice(5).replace(/^ /, "")).join("\n");
                if (!data) continue;
                const event = JSON.parse(data) as ExecEvent;
                yield event;
                if (event.type === "exit" || event.type === "error") return;
            }
            if (chunk.done) throw new Error("Execution engine stream ended before a result.");
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

export async function runExec(params: ExecParams & { stream: true }, signal?: AbortSignal): Promise<AsyncIterable<ExecEvent>>;
export async function runExec(params: ExecParams & { stream?: false }, signal?: AbortSignal): Promise<ExecResult>;
export async function runExec(params: ExecParams, signal?: AbortSignal): Promise<ExecResult | AsyncIterable<ExecEvent>>;
export async function runExec(params: ExecParams, signal?: AbortSignal): Promise<ExecResult | AsyncIterable<ExecEvent>> {
    const { runtime, cwd, argv, stdin, stream } = ExecParams.parse(params);
    const configResponse = await fetch("/plugin/private/ontology/command/config", { cache: "no-store", signal });
    if (!configResponse.ok) throw new Error(`Execution engine configuration is unavailable (HTTP ${configResponse.status}).`);
    const config = await configResponse.json() as { endpoint: string };
    if (!config.endpoint) throw new Error("Execution engine is not configured.");
    const endpoint = new URL(config.endpoint);
    if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.pathname !== "/exec") throw new Error("Expected an HTTP /exec endpoint.");
    const response = await fetch(endpoint.href, {
        method: "POST", headers: { "Content-Type": "application/json", Accept: stream ? "text/event-stream" : "application/json" },
        body: JSON.stringify({ runtime, cwd, argv, stdin, stream }), signal,
    });
    if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error || `Command endpoint returned HTTP ${response.status}.`);
    }
    return stream ? commandEvents(response) : await response.json() as ExecResult;
}

const Exec = defineAction({ name: "Exec", description: "Execute a command with HTTP POST /exec", params: ExecParams });
export default Exec;

export async function onAction(event: LibraryActionEvent<{ actions: { Exec: typeof Exec } }>) {
    if (event.type !== "Exec") return;
    const result = await runExec(event.params);
    if ("stdout" in result) return `${result.stdout}${result.stderr}Exit: ${result.exit_code}`;
    let output = "";
    for await (const part of result) {
        output += part.type === "exit" ? `Exit: ${part.exit_code}` : part.type === "error" ? part.error : part.text;
    }
    return output;
}
