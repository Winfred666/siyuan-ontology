import type { createKernelRequest } from "./api";
import { validGeometry } from "../../backend_core/geometry";

export function readNodeType(tags: string[]): string | undefined {
    return tags.map(tag => tag.trim()).find(tag => tag.startsWith("type/") && tag.length > 5)?.slice(5);
}

export function createNodeMetadata(request: ReturnType<typeof createKernelRequest>) {
    async function readNodeMetadata(id: string) {
        const attrs = await request<Record<string, string>>("/api/attr/getBlockAttrs", { id });
        const parts = attrs["custom-canvas"]?.split(",");
        const [x, y, width, height] = parts?.map(Number) ?? [];
        const geometry = { x, y, width, height };
        return { nodeType: readNodeType((attrs.tags ?? "").split(",")), icon: attrs.icon,
            geometry: parts?.length === 4 && parts.every(part => part.trim()) && validGeometry(geometry) ? geometry : undefined };
    }

    async function writeNodeType(id: string, nodeType: string): Promise<void> {
        const attrs = await request<Record<string, string>>("/api/attr/getBlockAttrs", { id });
        const tags = (attrs.tags ?? "").split(",").filter(tag => tag.trim() && !tag.trim().startsWith("type/"));
        if (nodeType.trim()) tags.push(`type/${nodeType.trim()}`);
        await request("/api/attr/setBlockAttrs", { id, attrs: { tags: tags.join(",") } });
    }
    return { readNodeMetadata, writeNodeType };
}
