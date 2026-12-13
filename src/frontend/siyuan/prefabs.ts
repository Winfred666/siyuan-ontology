import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { createHttpProvider } from "./openui-http";
import { createPrefabLoader, type PrefabModule } from "./prefab-module";
import { showMessage, type Plugin } from "siyuan";
import { createPrefabLibraries, setPrefabLibraries } from "../../frontend_core/fcomponent/prefab-library";

export const prefabModules: Record<string, PrefabModule> = {};

export async function registerNativePrefabs(plugin: Plugin, openPrefabLink: (url: string) => boolean) {
    const response = await fetch(`/plugin/private/${plugin.name}/prefabs/compiled`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Could not load prefabs: ${response.status}`);
    const { files, compiled } = await response.json() as { files: { source: string; compiled: string }[]; compiled: Record<string, string> };
    const load = createPrefabLoader(compiled);
    const names = new Set(Object.keys(openuiLibrary.components).map(name => name.toLowerCase()));
    const entries = files.filter(({ source }) => /^[A-Z].*\.tsx?$/.test(source) && !source.endsWith(".schema.ts"))
        .map(file => ({ file, module: load(file.compiled) }))
        .filter(({ module }) => !names.has(module.default.name.toLowerCase()));
    const modules = entries.map(({ module }) => module);
    for (const key of Object.keys(prefabModules)) delete prefabModules[key];
    for (const { file, module } of entries) prefabModules[file.source] = module;
    const definitions = modules.map(module => module.default);
    const libraries = createPrefabLibraries({
        components: definitions.filter(definition => "component" in definition),
        actions: definitions.filter(definition => "params" in definition),
    }, modules.filter(module => module.compact).map(module => module.default).filter(definition => "component" in definition));
    libraries.toolsForSource = createHttpProvider(libraries.library);
    libraries.onAction = async event => {
        try {
            if (event.type === "open_url" && typeof event.params?.url === "string") {
                const url = URL.parse(event.params.url);
                if (url && !openPrefabLink(url.href) && !["javascript:", "data:", "vbscript:"].includes(url.protocol)) {
                    window.open(url.href, "_blank", "noopener,noreferrer");
                }
                return;
            }
            const results = await Promise.all(modules.map(module => module.onAction?.(event)));
            for (const result of results) if (typeof result === "string") showMessage(result, 5000);
        }
        catch (error) { showMessage(String(error), 5000, "error"); }
    };
    setPrefabLibraries(libraries);
}
