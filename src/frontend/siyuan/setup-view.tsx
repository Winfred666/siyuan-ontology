import { useEffect, useState } from "react";
import { StarterPackage } from "./starter-package-view";
import { readSetupContext, checkSetupVault, readSetupInstallation, type SetupInstallation } from "./setup-api";
import { cliHandoff, execHandoff, installerPath, type SetupPlatform } from "./setup-policy";
import { agentHandoff } from "./setup-prompts";
import { openInstallerInTerminal } from "./desktop";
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
    openStarter: (id: string) => void;
};


export function SetupView({ signal, save, close, openStarter }: Props) {
    const [step, setStep] = useState<StepId>("vault");
    const [installation, setInstallation] = useState<SetupInstallation | null>(null);
    const [executionConsent, setExecutionConsent] = useState(false);
    const [vault, setVault] = useState("Checking vault…");
    const [cliCommand, setCliCommand] = useState<string | null>(null);
    const [execCommand, setExecCommand] = useState<string | null>(null);
    const [installer, setInstaller] = useState("");
    const [platform, setPlatform] = useState<SetupPlatform | null>(null);
    const [agentCommand, setAgentCommand] = useState(agentHandoff);
    const [cliError, setCliError] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");

    useEffect(() => {
        void checkSetupVault(signal).then(
            value => { if (!signal.aborted) setVault(value); },
            () => { if (!signal.aborted) setVault("Could not check notebooks — please use a dedicated vault. Notes change only after confirming a starter import."); },
        );
        void readSetupContext(signal).then(
            context => { if (!signal.aborted) {
                setPlatform(context.platform);
                setCliCommand(cliHandoff(context.workspace, context.patch, context.platform));
                setExecCommand(execHandoff(context.workspace, context.platform));
                setInstaller(installerPath(context.workspace, context.platform));
            } },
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
                <StarterPackage signal={signal} open={openStarter} />
            </>}

            {step === "cli" && <>
                <label className="ontology-setup__toggle">
                    <input type="checkbox" checked={installation?.cli ?? false} disabled />
                    <span>siyuan-cli installed</span>
                </label>
                <p className="ontology-setup__hint">Edit Canvas and notes from your terminal or agent. The installer handles its own Python and dependency setup.</p>
                <p className="ontology-setup__hint">Installs siyuan-cli and updates AI/MCP permissions and SiYuan’s agent prompt. Run on the same machine as SiYuan. The launcher discovers the live connection privately; no endpoint or token to copy.</p>
                    <p className="ontology-setup__heading">Copy to {platform === "win32" ? "PowerShell" : "your local terminal"} and run</p>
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
                    <span>Execution service installed</span>
                </label>
                <p className="ontology-setup__hint">Lets generative UI run machine commands through a local-only connection. FileExplorer and Git/SCM need it; base Canvas does not.</p>
                <p className="ontology-setup__warn">Security risk: installing enables a persistent service that can run shell commands as your user. Install only on a trusted machine.</p>
                <button type="button" className="b3-button b3-button--outline" onClick={() => setExecutionConsent(!executionConsent)}>
                    {executionConsent ? "Hide execution script" : "I understand; show execution script"}
                </button>
                {executionConsent && <>
                    <p className="ontology-setup__hint">Installs a local-only user service. It starts at login and runs independently of SiYuan and Terminal. The installer configures the endpoint automatically.</p>
                    {installer && "require" in window && <button type="button" className="b3-button b3-button--outline" onClick={() => {
                        void openInstallerInTerminal(installer).catch(() => { if (!signal.aborted) setMessage("Could not open the installer. Copy the command below instead."); });
                    }}>Open installer in {platform === "win32" ? "PowerShell" : "Terminal"}</button>}
                    <p className="ontology-setup__heading">Or copy to {platform === "win32" ? "PowerShell" : "a terminal"} and run</p>
                    {execCommand !== null && <CopyBlock title="Optional /exec" code={execCommand} onChange={setExecCommand} />}
                    {platform && <p className="ontology-setup__muted">Stop and remove login startup: <code>{platform === "win32" ? '& "$HOME\\.local\\bin\\siyuan-cli.cmd" service stop' : "~/.local/bin/siyuan-cli service stop"}</code></p>}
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
