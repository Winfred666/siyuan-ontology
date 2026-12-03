import type { VaultEdge, VaultNode } from "../../contracts/vault-graph";

interface DocumentRow { id: string; content: string; box: string; path: string }
interface ReferenceRow { source: string; target: string }
interface AttributeRow { block_id: string; name: string; value: string }

function prefabProps(value = "{}"): Record<string, unknown> {
    try {
        const data: unknown = JSON.parse(value);
        return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
    } catch { return {}; }
}

async function query<T>(stmt: string): Promise<T[]> {
    const response = await fetch("/api/query/sql", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stmt }),
    });
    if (!response.ok) throw new Error(`Could not read vault index (HTTP ${response.status}).`);
    const result = await response.json() as { code: number; msg?: string; data?: T[]; truncated?: boolean };
    if (result.code !== 0) throw new Error(result.msg || "Could not read vault index.");
    if (result.truncated) throw new Error("The vault index query was truncated.");
    return result.data ?? [];
}

export async function readVaultIndex(): Promise<{ nodes: VaultNode[]; edges: VaultEdge[] }> {
    const [documents, references, attributes] = await Promise.all([
        query<DocumentRow>("SELECT id, content, box, path FROM blocks WHERE type = 'd' ORDER BY box, path LIMIT -1"),
        query<ReferenceRow>("SELECT DISTINCT root_id AS source, def_block_root_id AS target FROM refs LIMIT -1"),
        query<AttributeRow>("SELECT a.block_id, a.name, a.value FROM attributes a JOIN blocks b ON b.id = a.block_id WHERE b.type = 'd' AND a.name IN ('custom-prefab', 'custom-url', 'custom-prefab-data') LIMIT -1"),
    ]);
    const ids = new Set(documents.map(doc => doc.id));
    const paths = new Map(documents.map(doc => [doc.box + doc.path, doc.id]));
    const attrs = new Map<string, Record<string, string>>();
    for (const attr of attributes) {
        const values = attrs.get(attr.block_id) ?? {};
        values[attr.name] = attr.value;
        attrs.set(attr.block_id, values);
    }
    const edges = new Map<string, VaultEdge>();
    const add = (kind: string, source: string | undefined, target: string) => {
        if (!source || !ids.has(source) || !ids.has(target)) return;
        const id = `${kind}:${source}:${target}`;
        edges.set(id, { id, source, target });
    };
    const nodes = documents.map((doc): VaultNode => {
        const parentPath = doc.path.slice(0, doc.path.lastIndexOf("/")) + ".sy";
        const parentId = paths.get(doc.box + parentPath);
        add("hierarchy", parentId, doc.id);
        const values = attrs.get(doc.id) ?? {};
        const props = prefabProps(values["custom-prefab-data"]);
        if (values["custom-url"]) props.url = values["custom-url"];
        return { id: doc.id, label: doc.content, parentId, prefab: values["custom-prefab"] || undefined, props };
    });
    for (const ref of references) add("reference", ref.source, ref.target);
    return { nodes, edges: [...edges.values()] };
}
