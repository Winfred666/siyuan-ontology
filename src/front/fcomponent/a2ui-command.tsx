import { useRef, useState, type ReactNode } from "react";
import type { A2UIValue } from "../../contracts/a2ui";
import type { CommandAction, HostProps } from "../../contracts/host-capabilities";
import catalog from "./a2ui-catalog.json";
import { resolveData } from "./a2ui-model";

function object(value: unknown): value is Record<string, A2UIValue> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function resolve(value: A2UIValue, data: A2UIValue, scope: A2UIValue): A2UIValue {
    if (Array.isArray(value)) return value.map(item => resolve(item, data, scope));
    if (!object(value)) return value;
    if (typeof value["@path"] === "string") {
        const result = resolveData(data, value["@path"], scope);
        if (result === undefined) throw new Error(`Missing command binding: ${value["@path"]}`);
        return result;
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item, data, scope)]));
}

export function readCommandAction(action: A2UIValue | undefined, data: A2UIValue, scope: A2UIValue, catalogId?: string): CommandAction {
    const call = object(action) ? action.functionCall : undefined;
    if (!object(call) || call["@call"] !== "exec" || (call.catalogId ?? catalogId) !== catalog.catalogId) {
        throw new Error("Expected the exec function from the command catalog.");
    }
    return readCommandArgs(call.args, data, scope);
}

export function readCommandArgs(value: A2UIValue | undefined, data: A2UIValue, scope = data): CommandAction {
    const args = value === undefined ? undefined : resolve(value, data, scope);
    if (!object(args)) throw new Error("Expected command arguments.");
    const { runtime, cwd, argv, stdin, stream } = args;
    if (!Array.isArray(argv) || !argv.length || !argv.every(item => typeof item === "string") ||
        (runtime !== undefined && typeof runtime !== "string") || (cwd !== undefined && typeof cwd !== "string") ||
        (stdin !== undefined && typeof stdin !== "string") || (stream !== undefined && typeof stream !== "boolean")) {
        throw new Error("Expected argv and optional runtime, cwd, stdin and stream.");
    }
    return { argv: argv as string[], ...(runtime === undefined ? {} : { runtime }), ...(cwd === undefined ? {} : { cwd }),
        ...(stdin === undefined ? {} : { stdin }), ...(stream === undefined ? {} : { stream }) };
}

interface CommandButtonProps extends HostProps {
    action: CommandAction;
    interactive?: boolean;
    disabled?: boolean;
    children: ReactNode;
}

export function CommandButton({ host, action, interactive, disabled, children }: CommandButtonProps) {
    const [busy, setBusy] = useState(false);
    const [output, setOutput] = useState("");
    const [error, setError] = useState("");
    const pending = useRef(false);
    const run = async () => {
        if (pending.current || !interactive || disabled) return;
        pending.current = true;
        setBusy(true);
        setOutput("");
        setError("");
        try {
            const result = await host.exec(action);
            if ("stdout" in result) {
                setOutput(result.stdout + result.stderr);
                if (result.exit_code !== 0) throw new Error(`Command exited with code ${result.exit_code}.`);
            } else for await (const event of result) {
                if (event.type === "error") throw new Error(event.error);
                if (event.type === "exit") {
                    if (event.exit_code !== 0) throw new Error(`Command exited with code ${event.exit_code}.`);
                } else setOutput(previous => previous + event.text);
            }
        } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
        finally { pending.current = false; setBusy(false); }
    };
    return <div className="nodrag nopan nowheel">
        <button type="button" disabled={!interactive || disabled || busy} onClick={event => {
            if (event.currentTarget.form?.reportValidity() !== false) void run();
        }}>{children}</button>
        {output && <pre aria-live="polite">{output}</pre>}
        {error && <div role="alert">{error}</div>}
    </div>;
}
