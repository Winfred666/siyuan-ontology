import type { VaultEdge, VaultGeometry, VaultNode } from "../../contracts/vault-graph";
import { readNodeMetadata } from "./node-type";

interface DocumentRow { id: string; content: string; box: string; path: string }
interface ReferenceRow { source: string; target: string }
interface PayloadRow { id: string; root_id: string; content: string; markdown: string }

async function firstPayload(blocks: PayloadRow[]): Promise<PayloadRow | undefined> {
    if (blocks.length < 2) return blocks[0];
    const ordered = await Promise.all(blocks.map(async block => {
        const response = await fetch("/api/block/getBlockIndex", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: block.id }),
        });
        if (!response.ok) throw new Error(`Could not read OpenUI block order (HTTP ${response.status}).`);
        const result = await response.json() as { code: number; data?: number; msg?: string };
        if (result.code !== 0 || typeof result.data !== "number") throw new Error(result.msg || "Could not read OpenUI block order.");
        return { block, index: result.data };
    }));
    ordered.sort((a, b) => a.index - b.index);
    return ordered[0].block;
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

export async function readVaultIndex(): Promise<{ nodes: VaultNode[]; edges: VaultEdge[]; geometry: VaultGeometry }> {
    const [documents, payloads, references, markdownLinks] = await Promise.all([
        query<DocumentRow>("SELECT id, content, box, path FROM blocks WHERE type = 'd' ORDER BY box, path LIMIT -1"),
        query<PayloadRow>("SELECT id, root_id, content, markdown FROM blocks WHERE type = 'custom' AND substr(markdown, 1, 19) = ';;;ontology/openui' || char(10) LIMIT -1"),
        query<ReferenceRow>("SELECT DISTINCT root_id AS source, def_block_root_id AS target FROM refs LIMIT -1"),
        query<ReferenceRow>(`SELECT DISTINCT s.root_id AS source, b.root_id AS target FROM spans s
            JOIN blocks b ON b.id = substr(s.markdown, instr(s.markdown, '](siyuan://blocks/') + length('](siyuan://blocks/'), 22)
            WHERE instr(' ' || s.type || ' ', ' a ') > 0 AND instr(s.markdown, '](siyuan://blocks/') > 0 LIMIT -1`),
    ]);
    const ids = new Set(documents.map(doc => doc.id));
    const paths = new Map(documents.map(doc => [doc.box + doc.path, doc.id]));
    const edges = new Map<string, VaultEdge>();
    const geometry: VaultGeometry = {};
    const add = (kind: string, source: string | undefined, target: string) => {
        if (!source || !ids.has(source) || !ids.has(target)) return;
        const id = `${kind}:${source}:${target}`;
        edges.set(id, { id, source, target });
    };
    const nodes = await Promise.all(documents.map(async (doc): Promise<VaultNode> => {
        const parentPath = doc.path.slice(0, doc.path.lastIndexOf("/")) + ".sy";
        const parentId = paths.get(doc.box + parentPath);
        add("hierarchy", parentId, doc.id);
        const { geometry: saved, ...metadata } = await readNodeMetadata(doc.id);
        if (saved) geometry[doc.id] = saved;
        const payload = await firstPayload(payloads.filter(block => block.root_id === doc.id));
        return { id: doc.id, label: doc.content, parentId, ...metadata,
            prefab: payload === undefined ? undefined : { type: "openui", source: payload.content, blockId: payload.id } };
    }));
    for (const ref of [...references, ...markdownLinks]) add("reference", ref.source, ref.target);
    return { nodes, edges: [...edges.values()], geometry };
}
