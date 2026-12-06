import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CommandAction, HostProps } from "../../contracts/host-capabilities";

export interface CommandOutput {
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
    result: CommandOutput;
    onResult: (result: CommandOutput) => void;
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
        const state: CommandOutput = { stdout: "", stderr: "", exit_code: null, status: "running", progress: 0, error: "" };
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
    return <div className="okf-openui-command nodrag nopan nowheel">
        <button type="button" disabled={!interactive || disabled || busy} aria-busy={busy} onClick={event => {
            const form = event.currentTarget.form;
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
