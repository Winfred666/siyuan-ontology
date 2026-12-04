import { useEffect, useRef, useState, type ReactNode } from "react";
import type { A2UIComponent, A2UIValue } from "../../contracts/a2ui";
import type { CommandAction, HostProps } from "../../contracts/host-capabilities";
import catalog from "./a2ui-catalog.json";
import { bindingPath, dataAt, evaluate } from "./a2ui-model";

function object(value: unknown): value is Record<string, A2UIValue> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

export function readCommandAction(action: A2UIValue | undefined, data: A2UIValue, scope: A2UIValue, catalogId?: string): CommandAction {
    const call = object(action) ? action.functionCall : undefined;
    if (!object(call) || call["@call"] !== "exec" || (call.catalogId ?? catalogId) !== catalog.catalogId) {
        throw new Error("Expected the exec function from the command catalog.");
    }
    return readCommandArgs(call.args, data, scope);
}

export function readCommandArgs(value: A2UIValue | undefined, data: A2UIValue, scope = data): CommandAction {
    if (!object(value)) throw new Error("Expected command arguments.");
    const args = Object.fromEntries(["runtime", "cwd", "argv", "stdin", "stream"]
        .filter(key => Object.prototype.hasOwnProperty.call(value, key)).map(key => [key, evaluate(value[key], data, scope)]));
    const { runtime, cwd, argv, stdin, stream } = args;
    if (!Array.isArray(argv) || !argv.length || !argv.every(item => typeof item === "string") ||
        (runtime !== undefined && typeof runtime !== "string") || (cwd !== undefined && typeof cwd !== "string") ||
        (stdin !== undefined && typeof stdin !== "string") || (stream !== undefined && typeof stream !== "boolean")) {
        throw new Error("Expected argv and optional runtime, cwd, stdin and stream.");
    }
    return { argv: argv as string[], ...(runtime === undefined ? {} : { runtime }), ...(cwd === undefined ? {} : { cwd }),
        ...(stdin === undefined ? {} : { stdin }), ...(stream === undefined ? {} : { stream }) };
}

export function commandResultBinding(component: A2UIComponent, data: A2UIValue, scopePath: string) {
    const metadata = component["@metadata"];
    const extensions = object(metadata) ? metadata.extensions : undefined;
    const binding = component.component === "Button" ? object(extensions) ? extensions.result : undefined : component.result;
    const path = bindingPath(binding, scopePath);
    const target = dataAt(data, path);
    if (!object(target)) throw new Error(`Missing or invalid command result binding: ${path}`);
    const value = { stdout: "", stderr: "", exit_code: null, status: "idle", progress: 0, error: "", ...target };
    if (typeof value.stdout !== "string" || typeof value.stderr !== "string" || typeof value.status !== "string" ||
        typeof value.progress !== "number" || typeof value.error !== "string" ||
        (value.exit_code !== null && typeof value.exit_code !== "number")) throw new Error(`Invalid command result: ${path}`);
    return { path, value: value as BoundCommandResult };
}

export interface BoundCommandResult {
    stdout: string;
    stderr: string;
    exit_code: number | null;
    status: string;
    progress: number;
    error: string;
}

interface CommandButtonProps extends HostProps {
    action: CommandAction;
    interactive?: boolean;
    disabled?: boolean;
    children: ReactNode;
    result: BoundCommandResult;
    onResult: (result: BoundCommandResult) => void;
}

export function CommandButton({ host, action, interactive, disabled, children, result: saved, onResult }: CommandButtonProps) {
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState("");
    const pending = useRef(false);
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const run = async () => {
        if (pending.current || !interactive || disabled) return;
        pending.current = true;
        setBusy(true);
        setNotice("");
        const state: BoundCommandResult = { stdout: "", stderr: "", exit_code: null, status: "running", progress: 0, error: "" };
        const publish = () => {
            if (!mounted.current) return;
            onResult({ ...state });
        };
        try {
            publish();
            const result = await host.exec(action);
            if ("stdout" in result) {
                state.stdout = result.stdout;
                state.stderr = result.stderr;
                state.exit_code = result.exit_code;
                publish();
            } else for await (const event of result) {
                if (event.type === "error") throw new Error(event.error);
                if (event.type === "exit") state.exit_code = event.exit_code;
                else state[event.type] += event.text;
                publish();
            }
            if (state.exit_code === null) throw new Error("Command stream ended without an exit event.");
            if (state.exit_code !== 0) throw new Error(`Command exited with code ${state.exit_code}.`);
            state.status = "success";
        } catch (failure) {
            state.error = failure instanceof Error ? failure.message : String(failure);
            state.status = "error";
        } finally {
            state.progress = 1;
            publish();
            pending.current = false;
            if (mounted.current) setBusy(false);
        }
    };
    return <div className="okf-a2ui-command nodrag nopan nowheel">
        <button type="button" disabled={!interactive || disabled || busy} aria-busy={busy} onClick={event => {
            const form = event.currentTarget.form;
            if (form?.querySelector("[data-a2ui-invalid-input]")) { setNotice("Resolve input binding errors before running."); return; }
            if (form?.reportValidity() !== false) void run();
        }}>{children}</button>
        <output aria-label="Command status">{saved.status}</output>
        <progress aria-label="Command completion" value={saved.progress} max={1} />
        {(saved.stdout || saved.stderr) && <pre aria-live="polite">{saved.stdout}{saved.stderr}</pre>}
        <button type="button" disabled={!interactive || (!saved.stdout && !saved.stderr)} onClick={async () => {
            if (!interactive) return;
            try { await navigator.clipboard.writeText(saved.stdout + saved.stderr); setNotice("Copied result."); }
            catch { setNotice("Could not copy result."); }
        }}>Copy result</button>
        {(notice || saved.error) && <div role={notice === "Copied result." ? "status" : "alert"}>{notice || saved.error}</div>}
    </div>;
}
