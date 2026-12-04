import type { A2UIValue } from "../../contracts/a2ui";

export type NodeModel = Record<string, A2UIValue>;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const OUTPUT_BYTES = 16 * 1024;

function stateValue(value: unknown, mode: "hydrate" | "save", key = ""): A2UIValue {
    if (value === null) return null;
    if (typeof value === "boolean") return mode === "hydrate" && key === "running" ? false : value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
        if (mode === "save" && (key === "stdout" || key === "stderr")) {
            const bytes = new TextEncoder().encode(value);
            if (bytes.length > OUTPUT_BYTES) return new TextDecoder().decode(bytes.subarray(0, OUTPUT_BYTES), { stream: true });
        }
        return value;
    }
    if (Array.isArray(value)) return value.map(item => stateValue(item, mode));
    if (!object(value)) throw new Error("Saved view state must contain JSON values.");
    const result = Object.fromEntries(Object.entries(value).map(([name, item]) => [name, stateValue(item, mode, name)]));
    if (mode === "hydrate" && result.status === "running") {
        result.status = "idle";
        if ("progress" in result) result.progress = 0;
    }
    return result;
}

export function hydrateDataModel(value: unknown): A2UIValue {
    return stateValue(value, "hydrate");
}

export function restoreNodeState(value: Record<string, unknown> | null): NodeModel {
    if (value !== null && !object(value)) throw new Error("Saved view state must be an object.");
    return hydrateDataModel(value ?? {}) as NodeModel;
}

export function persistNodeState(value: NodeModel): Record<string, unknown> {
    return stateValue(value, "save") as NodeModel;
}

export function mergeNodeState(defaults: A2UIValue, saved: NodeModel): A2UIValue {
    if (!Object.keys(saved).length) return defaults;
    const merged: NodeModel = object(defaults) ? { ...defaults } as NodeModel : {};
    for (const [key, value] of Object.entries(saved)) {
        merged[key] = object(value) ? mergeNodeState(merged[key] ?? {}, value as NodeModel) : value;
    }
    return merged;
}
