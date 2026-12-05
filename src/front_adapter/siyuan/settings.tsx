import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Setting, showMessage } from "siyuan";
import { VaultLintSettings } from "../../front/fcomponent/vault-lint-settings";
import type { createVaultLintSettings } from "./vault-lint-settings";
import type { createDebounceSettings } from "./debounce-settings";

function LintSettingsPanel({ settings }: { settings: ReturnType<typeof createVaultLintSettings> }) {
    const [config, setConfig] = useState(settings.read);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        let active = true;
        const refresh = () => { if (active) setConfig(settings.read()); };
        const unsubscribe = settings.subscribe(refresh);
        void settings.loaded.then(() => { if (active) { refresh(); setLoaded(true); } }, reason => {
            if (active) setError(String(reason));
        });
        return () => { active = false; unsubscribe(); };
    }, [settings]);
    if (error) return <p role="alert">{error}</p>;
    if (!loaded) return <p>Loading vault lint settings…</p>;
    return <VaultLintSettings key={config.script} config={config} onSave={settings.update} onReset={settings.reset} />;
}

export function createNativeSettings(lint: ReturnType<typeof createVaultLintSettings>, debounce: ReturnType<typeof createDebounceSettings>) {
    const roots = new Set<Root>();
    const dispose = () => { for (const root of roots) root.unmount(); roots.clear(); };
    const setting = new Setting({ destroyCallback: dispose });
    setting.addItem({
        title: "Save debounce (ms)", description: "Shared delay for debounced saves. Default: 500 ms.", direction: "row",
        createActionElement() {
            const input = document.createElement("input");
            input.type = "number"; input.min = "0"; input.step = "1"; input.className = "b3-text-field";
            input.setAttribute("aria-label", "Save debounce (ms)");
            input.value = String(debounce.read()); input.disabled = true;
            void debounce.loaded.then(() => { input.value = String(debounce.read()); input.disabled = false; },
                reason => showMessage(String(reason), 5000, "error"));
            input.addEventListener("change", () => {
                if (!input.checkValidity()) return;
                void debounce.update(input.valueAsNumber).catch(reason => {
                    input.value = String(debounce.read()); showMessage(String(reason), 5000, "error");
                });
            });
            return input;
        },
    });
    setting.addItem({
        title: "Vault lint", direction: "row",
        createActionElement() {
            const container = document.createElement("div");
            container.className = "okf-root";
            const root = createRoot(container);
            roots.add(root);
            root.render(<LintSettingsPanel settings={lint} />);
            return container;
        },
    });
    return { setting, dispose };
}
