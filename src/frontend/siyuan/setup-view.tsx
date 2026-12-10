import { useEffect, useState } from "react";
import { readSetupPolicies, checkSetupVault, setupHostEndpoint } from "./setup-api";
import { cliHandoff, execHandoff } from "./setup-policy";
import { agentHandoff } from "./setup-prompts";

export type SetupState = { seen: boolean; cli: boolean; exec: boolean };

type StepId = "vault" | "cli" | "agents" | "exec";

const STEPS: readonly { id: StepId; label: string }[] = [
    { id: "vault", label: "1. Vault" },
    { id: "cli", label: "2. CLI" },
    { id: "agents", label: "3. Agents" },
    { id: "exec", label: "4. /exec" },
];

type Props = {
    state: SetupState;
    signal: AbortSignal;
    save: (state: SetupState) => Promise<void>;
    close: () => void;
};

function CopyBlock({ title, code }: { title: string; code: string }) {
    const [copied, setCopied] = useState("");
    return <div className="ontology-setup__copy">
        <div className="ontology-setup__copy-head">
            <strong>{title}</strong>
            <div className="ontology-setup__copy-actions">
                {copied && <span role="status">{copied}</span>}
                <button type="button" className="b3-button b3-button--outline" onClick={() => {
                    void navigator.clipboard.writeText(code).then(
                        () => setCopied("Copied"),
                        () => setCopied("Copy unavailable — select and copy manually."),
                    );
                }}>Copy {title}</button>
            </div>
        </div>
        <pre><code>{code}</code></pre>
    </div>;
}

export function SetupView({ state, signal, save, close }: Props) {
    const [step, setStep] = useState<StepId>("vault");
    const [cli, setCli] = useState(state.cli);
    const [exec, setExec] = useState(state.exec);
    const [endpoint] = useState(setupHostEndpoint);
    const [vault, setVault] = useState("Checking vault…");
    const [cliCommand, setCliCommand] = useState("");
    const [cliError, setCliError] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");

    useEffect(() => {
        void checkSetupVault(signal).then(
            value => { if (!signal.aborted) setVault(value); },
            () => { if (!signal.aborted) setVault("Could not check notebooks — please use a dedicated vault. Setup never modifies your notes."); },
        );
        void readSetupPolicies(signal).then(
            patch => { if (!signal.aborted) setCliCommand(cliHandoff(endpoint, patch)); },
        ).catch(() => {
            if (!signal.aborted) setCliError("Could not prepare CLI permissions. Reopen Setup to try again.");
        });
    }, [signal, endpoint]);

    const goTo = (next: StepId) => {
        if (busy) return;
        setMessage("");
        setStep(next);
    };

    const finish = async () => {
        setBusy(true);
        try {
            await save({ seen: true, cli, exec });
            if (!signal.aborted) close();
        } catch {
            if (!signal.aborted) {
                setMessage("Could not save setup choices. Try again.");
                setBusy(false);
            }
        }
    };

    const currentIndex = STEPS.findIndex(item => item.id === step);
    const nextStep = STEPS[currentIndex + 1]?.id;
    const prevStep = STEPS[currentIndex - 1]?.id;

    return <div className="ontology-setup b3-typography">
        <nav className="ontology-setup__steps" aria-label="Setup steps">
            {STEPS.map(item => <button
                key={item.id}
                type="button"
                className={`ontology-setup__step${step === item.id ? " is-active" : ""}`}
                aria-current={step === item.id ? "step" : undefined}
                disabled={busy}
                onClick={() => goTo(item.id)}
            >{item.label}</button>)}
        </nav>

        <div className="ontology-setup__body">
            {step === "vault" && <>
                <p role="status" className="ontology-setup__vault">{vault}</p>
                <p className="ontology-setup__muted">Starter folder template is planned for <a href="https://github.com/Winfred666/siyuan-ontology/issues/6" target="_blank" rel="noopener noreferrer">issue #6</a>.</p>
            </>}

            {step === "cli" && <>
                <label className="ontology-setup__toggle">
                    <input type="checkbox" checked={cli} disabled={busy} onChange={event => setCli(event.target.checked)} />
                    <span>Install siyuan-cli</span>
                </label>
                <p className="ontology-setup__hint">Edit Canvas and notes from your terminal or agent. Needs Python 3 and <a href="https://docs.astral.sh/uv/getting-started/installation/" target="_blank" rel="noopener noreferrer">uv</a>.</p>
                {cli && <>
                    <p className="ontology-setup__hint">Installs <code>~/.local/bin/siyuan-cli</code> and sets AI/MCP permissions plus SiYuan’s agent prompt using existing connection configuration. Safe to rerun.</p>
                    <p className="ontology-setup__heading">Copy to your agent or run in command line</p>
                    {cliCommand
                        ? <CopyBlock title="CLI/stdio MCP" code={cliCommand} />
                        : <p role="status" className="ontology-setup__status">{cliError || "Preparing CLI command…"}</p>}
                </>}
            </>}

            {step === "agents" && <>
                <p className="ontology-setup__hint">Copy this to every agent working on your graph to initialize its instructions.</p>
                <CopyBlock title="Agent initialization" code={agentHandoff} />
            </>}

            {step === "exec" && <>
                <label className="ontology-setup__toggle">
                    <input type="checkbox" checked={exec} disabled={busy} onChange={event => setExec(event.target.checked)} />
                    <span>Optional /exec engine</span>
                </label>
                <p className="ontology-setup__hint">Lets generative UI run bash commands through a local-only HTTP endpoint (<code>http://127.0.0.1:8000/exec</code>). FileExplorer and Git/SCM need it; base Canvas does not.</p>
                {exec && <>
                    <p className="ontology-setup__warn">Security risk: this service can run shell commands on your machine. Use it only in a trusted environment. The plugin never starts it for you.</p>
                    <p className="ontology-setup__hint">Run from a published <code>siyuan-ontology</code> checkout after <code>pnpm run build</code> has created <code>dist/runtime</code>.</p>
                    <p className="ontology-setup__heading">Copy to your agent or run in command line</p>
                    <CopyBlock title="Optional /exec" code={execHandoff} />
                </>}
            </>}
        </div>

        {message && <p role="status" className="ontology-setup__status">{message}</p>}

        <footer className="ontology-setup__footer">
            <button type="button" className="b3-button b3-button--outline" disabled={busy || !prevStep} onClick={() => prevStep && goTo(prevStep)}>Back</button>
            <div className="ontology-setup__footer-actions">
                {nextStep
                    ? <button type="button" className="b3-button" disabled={busy} onClick={() => goTo(nextStep)}>Next</button>
                    : <button type="button" className="b3-button" disabled={busy} onClick={() => void finish()}>Finish</button>}
            </div>
        </footer>
    </div>;
}
