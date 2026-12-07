import type { createKernelRequest } from "./api";
import { validGeometry } from "../../backend_core/geometry";

export function createNodeMetadata(request: ReturnType<typeof createKernelRequest>) {
    async function readNodeMetadata(id: string) {
        const attrs = await request<Record<string, string>>("/api/attr/getBlockAttrs", { id });
        const parts = attrs["custom-canvas"]?.split(",");
        const [x, y, width, height] = parts?.map(Number) ?? [];
        const geometry = { x, y, width, height };
        return { nodeType: attrs["custom-ontology-type"] || undefined, icon: attrs.icon,
            geometry: parts?.length === 4 && parts.every(part => part.trim()) && validGeometry(geometry) ? geometry : undefined };
    }

    async function writeNodeType(id: string, nodeType: string): Promise<void> {
        await request("/api/attr/setBlockAttrs", { id, attrs: { "custom-ontology-type": nodeType.trim() } });
    }
    return { readNodeMetadata, writeNodeType };
}
