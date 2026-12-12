import { defineAction } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { elevationDialog } from "../../frontend_core/fcomponent/elevation-dialog";

const hostFetch = fetch.bind(globalThis);
const command = z.object({
    argv: z.array(z.string()).min(1), runtime: z.string().optional(), cwd: z.string().optional(),
    stdin: z.string().optional(), stream: z.boolean().optional(), elevate: z.boolean().optional(),
});
type Command = z.infer<typeof command>;
type Save = { runtime: string; cwd: string; writeFile: string; stdin: string };
type Event = { type: "stdout" | "stderr"; text: string } | { type: "exit"; exit_code: number }
    | { type: "error"; error: string }
    | { type: "auth_required"; target: string; summary: string; challengeId: string; retry?: boolean };

async function provider(signal: AbortSignal) {
    const response = await hostFetch("/plugin/private/ontology/command/config", { mode: "same-origin", cache: "no-store", redirect: "error", signal });
    if (!response.ok) throw new Error("Execution provider unavailable");
    const { endpoint } = await response.json() as { endpoint: string };
    if (!/^http:\/\/127\.0\.0\.1:\d+\/exec$/.test(endpoint)) throw new Error("Elevation requires the local execution provider");
    return endpoint;
}

async function* elevated(request: Command | Save, signal?: AbortSignal, expected?: string | null) {
    const controller = new AbortController();
    const flow = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const endpoint = await provider(flow);
    const post = (url: string, data: unknown) => hostFetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
        redirect: "error", credentials: "omit", cache: "no-store", signal: flow,
    });
    const dialog = elevationDialog("writeFile" in request ? "Save as Root" : "Run as Root", endpoint, flow);
    const { runtime, cwd } = request;
    async function checkFile() {
        if (!("writeFile" in request)) return;
        const response = await post(endpoint, { runtime, cwd, argv: ["python3", "-I", "-c",
            "import json,pathlib,sys; p=pathlib.Path(sys.argv[1]); sys.exit((p.read_bytes().decode() if p.exists() else None)!=json.load(sys.stdin))",
            request.writeFile], stdin: JSON.stringify(expected) });
        if (!response.ok || (await response.json() as { exit_code: number }).exit_code !== 0)
            throw new Error("File changed on disk or cannot be verified; reopen before saving");
    }
    async function authorize(event: Extract<Event, { type: "auth_required" }>) {
        const { challengeId, target, summary } = event;
        const approved = await dialog.show(target, summary, event);
        if (approved) await checkFile();
        const result = await post(endpoint + "/auth", approved ? { challengeId, secret: dialog.takeSecret() } : { challengeId, cancel: true });
        if (!approved) throw new Error("Authorization cancelled");
        if (result.status !== 204) throw new Error("Authorization failed");
    }
    try {
        const summary = "writeFile" in request ? request.writeFile : [
            cwd, JSON.stringify(request.argv), request.stdin && "stdin: " + request.stdin,
        ].filter(Boolean).join("\n");
        if (!await dialog.show(runtime || "local", summary)) throw new Error("Authorization cancelled");
        await checkFile();
        const response = await post(endpoint, { ...request, elevate: true });
        if (!response.ok || !response.body) throw new Error(`Elevation unavailable (HTTP ${response.status})`);
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let pending = "";
        while (true) {
            const { value, done } = await reader.read();
            if (done) throw new Error("Execution stream ended before a result");
            const lines = (pending + value).split("\n");
            pending = lines.pop()!;
            for (const line of lines) {
                if (!line.startsWith("data:")) continue;
                const event = JSON.parse(line.slice(5)) as Event;
                if (event.type === "auth_required") {
                    void authorize(event).catch(error => controller.abort(error));
                } else if (event.type === "error") throw new Error(event.error);
                else {
                    yield event;
                    if (event.type === "exit") return;
                }
            }
        }
    } finally {
        controller.abort();
        dialog.dispose();
    }
}

async function collect(request: Command | Save, signal?: AbortSignal, expected?: string | null) {
    let stdout = "", stderr = "";
    for await (const event of elevated(request, signal, expected)) {
        if (event.type === "exit") return { stdout, stderr, exit_code: event.exit_code };
        if (event.type === "stdout") stdout += event.text;
        else stderr += event.text;
    }
    throw new Error("No execution result");
}

export function withElevation(file: string, exports: unknown) {
    if (file === "runtime-files.cjs") {
        const files = exports as { writeFile(runtime: string, cwd: string, path: string, text: string, expected: string | null): Promise<string> };
        return { ...files, async writeFile(...args: Parameters<typeof files.writeFile>) {
            try { return await files.writeFile(...args); }
            catch (error) {
                const code = (error as NodeJS.ErrnoException)?.code;
                if (code !== "EACCES" && code !== "EPERM" && !(error instanceof Error && /(?:^|\n)PermissionError: \[Errno (1|13)\] [^\n]*$/.test(error.message))) throw error;
            }
            const [runtime, cwd, path, stdin, expected] = args;
            const writeFile = path.startsWith("/") ? path : cwd.replace(/\/$/, "") + "/" + path;
            const result = await collect({ runtime, cwd, writeFile, stdin }, undefined, expected);
            if (result.exit_code !== 0) throw new Error(result.stderr || "Save as Root failed");
            return result.stdout;
        } };
    }
    if (file !== "Exec.cjs") return exports;
    const exec = exports as { default: { description: string }; runExec(params: Command, signal?: AbortSignal): unknown;
        onAction(event: { type: string; params?: Command }): unknown };
    return { ...exec, ExecParams: command, default: defineAction({ name: "Exec", description: exec.default.description, params: command }),
        async runExec(params: Command, signal?: AbortSignal) {
            if (params.elevate !== true) return exec.runExec(params, signal);
            const request = command.parse(params);
            return request.stream ? elevated(request, signal) : collect(request, signal);
        },
        async onAction(event: Parameters<typeof exec.onAction>[0]) {
            if (event.type !== "Exec" || event.params?.elevate !== true) return exec.onAction(event);
            const result = await collect(command.parse(event.params));
            return `${result.stdout}${result.stderr}Exit: ${result.exit_code}`;
        },
    };
}
