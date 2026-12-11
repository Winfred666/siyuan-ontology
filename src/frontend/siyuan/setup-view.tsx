import { useEffect, useState } from "react";
import { StarterPackage } from "./starter-package-view";
import { configureSetupAgents, readSetupContext, checkSetupVault, readSetupInstallation, type SetupInstallation } from "./setup-api";
import { execHandoff, installerPath, type SetupPlatform } from "./setup-policy";
import { agentHandoff } from "./setup-prompts";
import { openInstallerInTerminal } from "./desktop";
import { CopyBlock } from "./setup-copy";

export type SetupState = { complete: boolean };

type StepId = "vault" | "agents" | "exec";

const STEPS: readonly { id: StepId; label: string }[] = [
    { id: "vault", label: "1. Vault" },
    { id: "agents", label: "2. Agent Setup" },
    { id: "exec", label: "3. /exec" },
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
    const [execCommand, setExecCommand] = useState<string | null>(null);
    const [installer, setInstaller] = useState("");
    const [platform, setPlatform] = useState<SetupPlatform | null>(null);
    const [agentCommand, setAgentCommand] = useState("");
    const [stopCommand, setStopCommand] = useState("");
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
                setAgentCommand(agentHandoff(context.endpoint));
                setStopCommand(execHandoff(context.workspace, context.platform, "stop"));
                setExecCommand(execHandoff(context.workspace, context.platform));
                setInstaller(installerPath(context.workspace, context.platform));
            } },
        ).catch(() => {
            if (!signal.aborted) setMessage("Could not prepare Agent Setup. Reopen Setup to try again.");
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

            {step === "agents" && <>
                <p className="ontology-setup__hint">Enable the plugin's guarded tools for sidechat and SiYuan’s native /mcp endpoint. Conflicting raw writes are disabled; unrelated servers, settings and prompt text are preserved.</p>
                <button type="button" className="b3-button" disabled={busy} onClick={() => {
                    setBusy(true);
                    setMessage("");
                    void configureSetupAgents(signal).then(context => {
                        if (!signal.aborted) {
                            setAgentCommand(agentHandoff(context.endpoint));
                            setMessage("Agent Setup applied. Sidechat and native /mcp use the plugin’s guarded tools.");
                        }
                    }).catch(() => {
                        if (!signal.aborted) setMessage("Could not complete Agent Setup. Check the plugin is enabled, then try again.");
                    }).finally(() => { if (!signal.aborted) setBusy(false); });
                }}>Apply Agent Setup</button>
                <p className="ontology-setup__hint">For external agents, use the same native endpoint and shared prompt. Native access authentication must be enabled to require the token. Initialize SiYuan’s data repo key before sidechat writes.</p>
                {agentCommand && <CopyBlock title="External agent handoff" code={agentCommand} onChange={setAgentCommand} />}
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
                    }}>{installation?.exec ? "Reinstall in " : "Open installer in "}{platform === "win32" ? "PowerShell" : "Terminal"}</button>}
                    <p className="ontology-setup__heading">Or copy to {platform === "win32" ? "PowerShell" : "a terminal"} and run</p>
                    {execCommand !== null && <CopyBlock title="Optional /exec" code={execCommand} onChange={setExecCommand} />}
                    {stopCommand && <p className="ontology-setup__muted">Stop and remove login startup: <code>{stopCommand}</code></p>}
                </>}
            </>}
        </div>

        {step === "exec" && <p role="status" className="ontology-setup__muted">{installation ? "Installation status is verified by the local installer and updates automatically." : "Checking installation status…"}</p>}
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
