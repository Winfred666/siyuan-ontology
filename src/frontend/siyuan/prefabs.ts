import { createPrefabLoader, type PrefabModule } from "./prefab-module";
import { showMessage } from "siyuan";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { createPrefabLibraries, setPrefabLibraries } from "../../frontend_core/fcomponent/prefab-library";

export const prefabModules: Record<string, PrefabModule> = {};

export async function registerNativePrefabs(host: HostCapabilities, pluginName: string) {
    const response = await fetch(`/plugin/private/${pluginName}/prefabs/compiled`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Could not load prefabs: ${response.status}`);
    const { files, compiled } = await response.json() as { files: { source: string; compiled: string }[]; compiled: Record<string, string> };
    const load = createPrefabLoader(compiled);
    const entries = files.filter(file => /^[A-Z].*\.tsx?$/.test(file.source));
    const modules = entries.map(file => load(file.compiled));
    for (const key of Object.keys(prefabModules)) delete prefabModules[key];
    entries.forEach((file, index) => { prefabModules[file.source] = modules[index]; });
    const definitions = modules.map(module => module.default);
    const libraries = createPrefabLibraries({
        components: definitions.filter(definition => "component" in definition),
        actions: definitions.filter(definition => "params" in definition),
    }, modules.filter(module => module.compact).map(module => module.default).filter(definition => "component" in definition));
    libraries.onAction = async event => {
        try {
            const results = await Promise.all(modules.map(module => module.onAction?.(event, host)));
            for (const result of results) if (typeof result === "string") showMessage(result, 5000);
        }
        catch (error) { showMessage(String(error), 5000, "error"); }
    };
    setPrefabLibraries(libraries);
}
