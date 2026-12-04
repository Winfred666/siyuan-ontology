import type { VaultEdge, VaultNode } from "../../contracts/vault-graph";
import { readNodeType } from "./node-type";

interface DocumentRow { id: string; content: string; box: string; path: string }
interface ReferenceRow { source: string; target: string }
interface LinkRow { source: string; markdown: string }
interface CodeRow { id: string; root_id: string; content: string; markdown: string }

async function firstPayload(blocks: CodeRow[]): Promise<string> {
    const candidates = blocks.filter(block => /^(`{3,}|~{3,})jsonl?\s*\r?\n/i.test(block.markdown));
    if (candidates.length < 2) return candidates[0]?.content ?? "";
    const ordered = await Promise.all(candidates.map(async block => {
        const response = await fetch("/api/block/getBlockIndex", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: block.id }),
        });
        if (!response.ok) throw new Error(`Could not read code block order (HTTP ${response.status}).`);
        const result = await response.json() as { code: number; data?: number; msg?: string };
        if (result.code !== 0 || typeof result.data !== "number") throw new Error(result.msg || "Could not read code block order.");
        return { block, index: result.data };
    }));
    ordered.sort((a, b) => a.index - b.index);
    return ordered[0].block.content;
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
    const [documents, references, links, codes] = await Promise.all([
        query<DocumentRow>("SELECT id, content, box, path FROM blocks WHERE type = 'd' ORDER BY box, path LIMIT -1"),
        query<ReferenceRow>("SELECT DISTINCT root_id AS source, def_block_root_id AS target FROM refs LIMIT -1"),
        query<LinkRow>("SELECT root_id AS source, markdown FROM spans WHERE INSTR(' ' || type || ' ', ' a ') > 0 LIMIT -1"),
        query<CodeRow>("SELECT c.id, c.root_id, c.content, c.markdown FROM blocks c JOIN blocks d ON d.id = c.root_id WHERE c.type = 'c' AND d.type = 'd' AND d.content LIKE '%.a2ui' LIMIT -1"),
    ]);
    const nativeLinks = links.flatMap(link => {
        const target = /\]\(\s*<?siyuan:\/\/blocks\/(\d{14}-[a-z0-9]{7})(?=[/?#>\s)])[^)]*\)$/i.exec(link.markdown)?.[1];
        return target ? [{ source: link.source, target }] : [];
    });
    const targets = [...new Set(nativeLinks.map(link => link.target))];
    const roots = new Map((targets.length ? await query<{ id: string; root_id: string }>(
        `SELECT id, root_id FROM blocks WHERE id IN (${targets.map(id => `'${id}'`).join(",")}) LIMIT -1`,
    ) : []).map(block => [block.id, block.root_id]));
    const ids = new Set(documents.map(doc => doc.id));
    const paths = new Map(documents.map(doc => [doc.box + doc.path, doc.id]));
    const payloads = new Map(await Promise.all(documents.filter(doc => doc.content.endsWith(".a2ui"))
        .map(async doc => [doc.id, await firstPayload(codes.filter(block => block.root_id === doc.id))] as const)));
    const edges = new Map<string, VaultEdge>();
    const add = (kind: string, source: string | undefined, target: string) => {
        if (!source || !ids.has(source) || !ids.has(target)) return;
        const id = `${kind}:${source}:${target}`;
        edges.set(id, { id, source, target });
    };
    const nodes = await Promise.all(documents.map(async (doc): Promise<VaultNode> => {
        const parentPath = doc.path.slice(0, doc.path.lastIndexOf("/")) + ".sy";
        const parentId = paths.get(doc.box + parentPath);
        add("hierarchy", parentId, doc.id);
        return { id: doc.id, label: doc.content, parentId, nodeType: await readNodeType(doc.id),
            prefab: payloads.has(doc.id) ? { type: "a2ui", payload: payloads.get(doc.id)! } : undefined };
    }));
    for (const ref of references) add("reference", ref.source, ref.target);
    for (const link of nativeLinks) {
        const target = roots.get(link.target);
        if (target) add("reference", link.source, target);
    }
    return { nodes, edges: [...edges.values()] };
}
