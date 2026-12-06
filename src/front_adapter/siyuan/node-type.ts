import type { VaultNodeGeometry } from "../../contracts/vault-graph";

export async function attributes<T>(route: "getBlockAttrs" | "setBlockAttrs", body: object): Promise<T> {
    const response = await fetch(`/api/attr/${route}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Could not ${route} (HTTP ${response.status}).`);
    const result = await response.json() as { code: number; msg: string; data: T };
    if (result.code !== 0) throw new Error(result.msg || `Could not ${route}.`);
    return result.data;
}

export function validGeometry(value: VaultNodeGeometry | undefined): value is VaultNodeGeometry {
    return !!value && [value.x, value.y, value.width, value.height].every(Number.isFinite) && value.width > 0 && value.height > 0;
}

export async function readNodeMetadata(id: string) {
    const attrs = await attributes<Record<string, string>>("getBlockAttrs", { id });
    const parts = attrs["custom-canvas"]?.split(",");
    const [x, y, width, height] = parts?.map(Number) ?? [];
    const geometry = { x, y, width, height };
    return { nodeType: attrs["custom-ontology-type"] || undefined, icon: attrs.icon,
        geometry: parts?.length === 4 && parts.every(part => part.trim()) && validGeometry(geometry) ? geometry : undefined };
}

export async function writeNodeType(id: string, nodeType: string): Promise<void> {
    await attributes("setBlockAttrs", { id, attrs: { "custom-ontology-type": nodeType.trim() } });
}
