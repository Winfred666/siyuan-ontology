import { useEffect, useMemo, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Setting } from "siyuan";
import { PrefabManager } from "../../front/fcomponent/prefab-manager";
import type { createPrefabSettings } from "./prefab-settings";
import { gitCmsIO } from "./git-cms";
import { fleetStatsIO } from "./fleet-stats";
import { fileExplorerIO } from "./file-explorer";

export type PrefabSettings = ReturnType<typeof createPrefabSettings>;

export function usePrefabBindings(settings: PrefabSettings) {
    const prefabs = usePrefabs(settings);
    return useMemo(() => ({ prefabs, git: gitCmsIO, fleet: fleetStatsIO, files: fileExplorerIO }), [prefabs]);
}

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

export function createNativeSettings(settings: PrefabSettings) {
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
    return { setting, dispose };
}
