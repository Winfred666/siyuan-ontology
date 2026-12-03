import type { VaultEdge, VaultNode } from "../../contracts/vault-graph";

interface DocumentRow { id: string; content: string; box: string; path: string }
interface ReferenceRow { source: string; target: string }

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
    const [documents, references] = await Promise.all([
        query<DocumentRow>("SELECT id, content, box, path FROM blocks WHERE type = 'd' ORDER BY box, path LIMIT -1"),
        query<ReferenceRow>("SELECT DISTINCT root_id AS source, def_block_root_id AS target FROM refs LIMIT -1"),
    ]);
    const ids = new Set(documents.map(doc => doc.id));
    const paths = new Map(documents.map(doc => [doc.box + doc.path, doc.id]));
    const edges = new Map<string, VaultEdge>();
    const add = (kind: string, source: string | undefined, target: string) => {
        if (!source || !ids.has(source) || !ids.has(target)) return;
        const id = `${kind}:${source}:${target}`;
        edges.set(id, { id, source, target });
    };
    for (const doc of documents) {
        const parentPath = doc.path.slice(0, doc.path.lastIndexOf("/")) + ".sy";
        add("hierarchy", paths.get(doc.box + parentPath), doc.id);
    }
    for (const ref of references) add("reference", ref.source, ref.target);
    return { nodes: documents.map(doc => ({ id: doc.id, label: doc.content })), edges: [...edges.values()] };
}
