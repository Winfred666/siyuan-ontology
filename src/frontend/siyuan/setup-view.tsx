import { Circle, CircleCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { StarterPackage } from "./starter-package-view";
import { configureSetupAgents, readSetupContext, setupRequest, readSetupInstallation, type SetupInstallation } from "./setup-api";
import { execHandoff, installerPath, type SetupPlatform } from "./setup-policy";
import { agentHandoff, prefabHandoff } from "./setup-prompts";
import { openInstallerInTerminal } from "./desktop";
import { CopyBlock } from "./setup-copy";

export type SetupState = { complete: boolean };

type StepId = "vault" | "prefabs" | "agents" | "exec";

const STEPS: readonly { id: StepId; label: string }[] = [
    { id: "vault", label: "Vault" },
    { id: "prefabs", label: "Frontend Prefabs" },
    { id: "agents", label: "Agent Setup" },
    { id: "exec", label: "Backend /exec" },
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
    const [notebooks, setNotebooks] = useState<{ id: string; name: string }[] | null>();
    const [projectFolder, setProjectFolder] = useState("prefab-starter");
    const [noteWriter, setNoteWriter] = useState<string>();
    const [denied, setDenied] = useState<string[]>([]);
    const [restore, setRestore] = useState<string[]>([]);
    const [agentsReady, setAgentsReady] = useState(false);
    const [execCommand, setExecCommand] = useState<string | null>(null);
    const [installer, setInstaller] = useState("");
    const [platform, setPlatform] = useState<SetupPlatform | null>(null);
    const [agentCommand, setAgentCommand] = useState("");
    const [stopCommand, setStopCommand] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");

    useEffect(() => {
        void setupRequest<{ notebooks: { id: string; name: string; closed: boolean }[] }>("/api/notebook/lsNotebooks", {}, signal).then(
            result => { if (!signal.aborted) setNotebooks(result.notebooks.filter(item => !item.closed)); },
            () => { if (!signal.aborted) setNotebooks(null); },
        );
        void readSetupContext(signal).then(
            context => { if (!signal.aborted) {
                setDenied(context.denied);
                if (context.applied) setAgentsReady(true);
                setNoteWriter(context.noteWriter);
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

    const done = { vault: !!notebooks, agents: agentsReady, exec: installation?.exec };
    const currentIndex = STEPS.findIndex(item => item.id === step);
    const nextStep = STEPS[currentIndex + 1]?.id;
    const prevStep = STEPS[currentIndex - 1]?.id;

    return <div className="ontology-setup b3-typography">
        <nav className="ontology-setup__steps" aria-label="Setup steps">
            {STEPS.map(item => <button
                key={item.id}
                type="button"
                className={`ontology-setup__step${step === item.id ? " is-active" : ""}`}
                aria-label={`${item.label}: ${item.id === "prefabs" ? "Optional" : done[item.id] ? "Done" : "Pending"}`}
                aria-current={step === item.id ? "step" : undefined}
                disabled={busy}
                onClick={() => goTo(item.id)}
            >
                {item.id !== "prefabs" && (done[item.id] ? <CircleCheck size={14} aria-hidden /> : <Circle size={14} aria-hidden />)}
                {item.label}
            </button>)}
        </nav>

        <div className="ontology-setup__body">
            {step === "vault" && <p className="ontology-setup__hint">
                Import guidance documents into the selected notebook. The plugin works across the entire workspace.
            </p>}
            {step === "vault" && notebooks === null && <p role="alert">Could not load notebooks.</p>}
            {step === "vault" && notebooks && <StarterPackage notebooks={notebooks} signal={signal} open={openStarter} />}

            {step === "prefabs" && <>
                <p className="ontology-setup__hint">
                    Optional. Built-in widgets need no setup. To add custom widgets, choose a new folder and run the command in Bash.
                </p>
                <label>Project folder
                    <input className="b3-text-field fn__block" value={projectFolder} spellCheck={false}
                        onChange={event => setProjectFolder(event.currentTarget.value)} />
                </label>
                <p className="ontology-setup__warn">
                    Installing dependencies can run third-party code. Deployment sends the bundle and your local folder path to this SiYuan host.
                </p>
                {projectFolder.trim() && <CopyBlock title="prefab command" code={prefabHandoff(window.location.origin, projectFolder)} />}
            </>}

            {step === "agents" && <>
                <p className="ontology-setup__hint">Apply enables Ontology tools for Agent and exposes them over MCP. It updates the Ontology instructions and blocks raw block, document and attribute tools, including their read actions.
                    {noteWriter && <> Guarded note writer: <code>{noteWriter}</code>.</>}</p>
                {denied.length > 0 && <details>
                    <summary>Restore native defaults for other blocked tools</summary>
                    <p>Check only the tools you want to allow again when you apply Setup.</p>
                    {denied.map(key => <div key={key}><label>
                        <input type="checkbox" disabled={busy} checked={restore.includes(key)} onChange={event =>
                            setRestore(event.target.checked ? [...restore, key] : restore.filter(item => item !== key))} />
                        {key}
                    </label></div>)}
                </details>}
                <button type="button" className="b3-button" disabled={busy} onClick={() => {
                    setBusy(true);
                    setMessage("");
                    void configureSetupAgents(signal, restore).then(context => {
                        if (!signal.aborted) {
                            setAgentCommand(agentHandoff(context.endpoint));
                            setNoteWriter(context.noteWriter);
                            setAgentsReady(context.applied);
                            if (!context.applied) setMessage("Could not verify Agent and MCP settings. Try applying again.");
                            setDenied(context.denied);
                            setRestore([]);
                        }
                    }).catch(() => {
                        if (!signal.aborted) setMessage("Could not complete Agent Setup. Check the plugin is enabled, then try again.");
                    }).finally(() => { if (!signal.aborted) setBusy(false); });
                }}>Apply Agent Setup</button>
                <p className="ontology-setup__hint">Enable native authentication for token access. Initialize the data repo key before sidechat writes.</p>
                {agentCommand && <CopyBlock title="External agent handoff" code={agentCommand} onChange={setAgentCommand} />}
            </>}

            {step === "exec" && <>
                <p className="ontology-setup__warn">This local service starts at login and runs shell commands as you. Install only on a trusted machine.</p>
                <button type="button" className="b3-button b3-button--outline" onClick={() => setExecutionConsent(!executionConsent)}>
                    {executionConsent ? "Hide execution script" : "I understand; show execution script"}
                </button>
                {executionConsent && <>
                    {installer && "require" in window && <button type="button" className="b3-button b3-button--outline" onClick={() => {
                        void openInstallerInTerminal(installer).catch(() => { if (!signal.aborted) setMessage("Could not open the installer. Copy the command below instead."); });
                    }}>{installation?.exec ? "Reinstall in " : "Open installer in "}{platform === "win32" ? "PowerShell" : "Terminal"}</button>}
                    {execCommand !== null && <CopyBlock title="/exec installer" code={execCommand} onChange={setExecCommand} />}
                    {stopCommand && <p className="ontology-setup__muted">
                        Uninstall the local /exec HTTP service. This stops it and prevents it from starting at login. Runtime files stay on disk.
                        <br /><code>{stopCommand}</code>
                    </p>}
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
