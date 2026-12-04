import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Setting } from "siyuan";
import { PrefabManager } from "../../front/fcomponent/prefab-manager";
import { VaultLintSettings } from "../../front/fcomponent/vault-lint-settings";
import type { createVaultLintSettings } from "./vault-lint-settings";
import type { createPrefabSettings } from "./prefab-settings";

export type PrefabSettings = ReturnType<typeof createPrefabSettings>;

export function usePrefabs(settings: PrefabSettings) {
    const [prefabs, setPrefabs] = useState(settings.list);
    useEffect(() => {
        let active = true;
        const refresh = () => { if (active) setPrefabs(settings.list()); };
        const unsubscribe = settings.subscribe(refresh);
        void settings.loaded.then(refresh);
        return () => { active = false; unsubscribe(); };
    }, [settings]);
    return prefabs;
}

function SettingsPanel({ settings }: { settings: PrefabSettings }) {
    const prefabs = usePrefabs(settings);
    return <PrefabManager prefabs={prefabs} onEnabledChange={(id, enabled) => settings.update(id, enabled)}
        onUninstall={id => settings.update(id, null)} />;
}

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

export function createNativeSettings(settings: PrefabSettings, lint: ReturnType<typeof createVaultLintSettings>) {
    const roots = new Set<Root>();
    const dispose = () => { for (const root of roots) root.unmount(); roots.clear(); };
    const setting = new Setting({ destroyCallback: dispose });
    setting.addItem({
        title: "Built-in prefabs", direction: "row",
        createActionElement() {
            const container = document.createElement("div");
            container.className = "okf-root";
            const root = createRoot(container);
            roots.add(root);
            root.render(<SettingsPanel settings={settings} />);
            return container;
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
