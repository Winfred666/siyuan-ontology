import { showMessage } from "siyuan";
import type { DefinedAction, DefinedComponent, RendererProps } from "@openuidev/react-lang";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { createPrefabLibraries, setPrefabLibraries } from "../../frontend_core/fcomponent/prefab-library";

interface PrefabModule {
    default: DefinedComponent | DefinedAction;
    onAction?: (event: Parameters<NonNullable<RendererProps["onAction"]>>[0], host: HostCapabilities) => string | void | Promise<string | void>;
    compact?: boolean;
}

export const prefabModules = import.meta.glob<PrefabModule>("../../frontend_prefabs/[A-Z]*.{ts,tsx}", { eager: true });
const modules = Object.values(prefabModules);

export function registerNativePrefabs(host: HostCapabilities) {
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
