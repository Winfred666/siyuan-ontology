import { useEffect, useState } from "react";
import { readSetupPolicies, checkSetupVault, readSetupInstallation, type SetupInstallation } from "./setup-api";
import { cliHandoff, execHandoff } from "./setup-policy";
import { agentHandoff } from "./setup-prompts";
import { CopyBlock } from "./setup-copy";

export type SetupState = { complete: boolean };

type StepId = "vault" | "cli" | "agents" | "exec";

const STEPS: readonly { id: StepId; label: string }[] = [
    { id: "vault", label: "1. Vault" },
    { id: "cli", label: "2. CLI" },
    { id: "agents", label: "3. Agents" },
    { id: "exec", label: "4. /exec" },
];

type Props = {
    signal: AbortSignal;
    save: (state: SetupState) => Promise<void>;
    close: () => void;
};


export function SetupView({ signal, save, close }: Props) {
    const [step, setStep] = useState<StepId>("vault");
    const [installation, setInstallation] = useState<SetupInstallation | null>(null);
    const [executionConsent, setExecutionConsent] = useState(false);
    const [vault, setVault] = useState("Checking vault…");
    const [cliCommand, setCliCommand] = useState<string | null>(null);
    const [execCommand, setExecCommand] = useState<string | null>(null);
    const [agentCommand, setAgentCommand] = useState(agentHandoff);
    const [cliError, setCliError] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");

    useEffect(() => {
        void checkSetupVault(signal).then(
            value => { if (!signal.aborted) setVault(value); },
            () => { if (!signal.aborted) setVault("Could not check notebooks — please use a dedicated vault. Setup never modifies your notes."); },
        );
        void readSetupPolicies(signal).then(
            patch => { if (!signal.aborted) { setCliCommand(cliHandoff(location.origin, patch)); setExecCommand(execHandoff(location.origin)); } },
        ).catch(() => {
            if (!signal.aborted) setCliError("Could not prepare CLI permissions. Reopen Setup to try again.");
        });
    }, [signal]);

    useEffect(() => {
        const update = () => { void readSetupInstallation(signal).then(value => {
            if (!signal.aborted) setInstallation(value);
        }).catch(() => { if (!signal.aborted) setInstallation(null); }); };
        update();
        const timer = setInterval(update, 2000);
        window.addEventListener("focus", update);
        return () => { clearInterval(timer); window.removeEventListener("focus", update); };
    }, [signal]);

    const goTo = (next: StepId) => {
        if (busy) return;
        setMessage("");
        setStep(next);
    };

    const finish = async () => {
        setBusy(true);
        try {
            await save({ complete: true });
            if (!signal.aborted) close();
        } catch {
            if (!signal.aborted) {
                setMessage("Could not save Setup completion. Try again.");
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
                    <input type="checkbox" checked={installation?.cli ?? false} disabled />
                    <span>siyuan-cli installed</span>
                </label>
                <p className="ontology-setup__hint">Edit Canvas and notes from your terminal or agent. Needs Python 3 and <a href="https://docs.astral.sh/uv/getting-started/installation/" target="_blank" rel="noopener noreferrer">uv</a>.</p>
                <p className="ontology-setup__hint">Installs <code>~/.local/bin/siyuan-cli</code>, updates AI/MCP permissions and SiYuan’s agent prompt. Run on the same machine as SiYuan. The launcher discovers the live connection privately; no endpoint or token to copy.</p>
                    <p className="ontology-setup__heading">Copy to your local terminal and run</p>
                    {cliCommand !== null
                        ? <CopyBlock title="CLI/stdio MCP" code={cliCommand} onChange={setCliCommand} />
                        : <p role="status" className="ontology-setup__status">{cliError || "Preparing CLI command…"}</p>}
            </>}

            {step === "agents" && <>
                <p className="ontology-setup__hint">Copy this to every agent working on your graph to initialize its instructions.</p>
                <CopyBlock title="Agent initialization" code={agentCommand} onChange={setAgentCommand} />
            </>}

            {step === "exec" && <>
                <label className="ontology-setup__toggle">
                    <input type="checkbox" checked={installation?.exec ?? false} disabled />
                    <span>Execution runtime installed</span>
                </label>
                <p className="ontology-setup__hint">Lets generative UI run bash commands through a local-only connection. FileExplorer and Git/SCM need it; base Canvas does not.</p>
                <p className="ontology-setup__warn">Security risk: this service can run shell commands on your machine. The plugin never starts it for you.</p>
                <button type="button" className="b3-button b3-button--outline" onClick={() => setExecutionConsent(!executionConsent)}>
                    {executionConsent ? "Hide execution script" : "I understand; show execution script"}
                </button>
                {executionConsent && <>
                    <p className="ontology-setup__hint">Uses the runtime in this ZIP. Keep the terminal open while using execution; Ctrl+C stops it. Needs Python 3 and uv.</p>
                    <p className="ontology-setup__heading">Copy to your local terminal and run</p>
                    {execCommand !== null && <CopyBlock title="Optional /exec" code={execCommand} onChange={setExecCommand} />}
                </>}
            </>}
        </div>

        <p role="status" className="ontology-setup__muted">{installation ? "Installation status is verified by the local installer and updates automatically." : "Checking installation status…"}</p>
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
