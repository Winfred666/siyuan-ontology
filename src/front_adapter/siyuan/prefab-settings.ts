import type { Plugin } from "siyuan";
import type { BuiltinPrefabMetadata } from "../../contracts/vault-graph";
import { DEFAULT_BUILTIN_PREFABS } from "../../front/fcomponent/prefab-manager";

const SETTINGS_KEY = "builtin_prefabs";
type OptionalStates = Record<string, boolean | null>;

export function createPrefabSettings(plugin: Pick<Plugin, "loadData" | "saveData">) {
    let states: OptionalStates = {};
    const listeners = new Set<() => void>();
    const loaded = plugin.loadData(SETTINGS_KEY).then((value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return;
        const data = value as Record<string, unknown>;
        for (const prefab of DEFAULT_BUILTIN_PREFABS) {
            if (!prefab.required && (typeof data[prefab.id] === "boolean" || data[prefab.id] === null)) {
                states[prefab.id] = data[prefab.id] as boolean | null;
            }
        }
    });
    let pending = loaded;
    const list = (): readonly BuiltinPrefabMetadata[] => DEFAULT_BUILTIN_PREFABS.flatMap<BuiltinPrefabMetadata>(prefab => {
        if (prefab.required) return [prefab];
        const state = states[prefab.id];
        return state === null ? [] : [{ ...prefab, enabled: state ?? prefab.enabled }];
    });
    const update = (id: BuiltinPrefabMetadata["id"], value: boolean | null) => {
        const operation = pending.then(async () => {
            if (!DEFAULT_BUILTIN_PREFABS.some(prefab => prefab.id === id && !prefab.required)) {
                throw new Error("The mandatory document prefab cannot be changed.");
            }
            const next = { ...states, [id]: value };
            const result: unknown = await plugin.saveData(SETTINGS_KEY, next);
            if (result && typeof result === "object" && "code" in result && result.code !== 0) {
                throw new Error("Could not save prefab settings.");
            }
            states = next;
            for (const listener of listeners) listener();
        });
        pending = operation.catch(() => {});
        return operation;
    };
    return { loaded, list, update,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        dispose() { listeners.clear(); },
    };
}
