import type { VaultEdge, VaultGeometry, VaultNode } from "../../contracts/vault-graph";
import { SiYuanProtocol } from "../../contracts/pending-batch";
import { createNodeMetadata, readNodeType } from "./node-type";
import type { createKernelRequest } from "./api";

interface DocumentRow { id: string; content: string; box: string; path: string; tag: string }
interface ReferenceRow { source: string; target: string }
interface PayloadRow { id: string; root_id: string; type: "custom" | "c"; content: string }
const blockLink = `](${SiYuanProtocol.value}//blocks/`;

export function createVaultIndex(request: ReturnType<typeof createKernelRequest>) {
    const { readNodeMetadata } = createNodeMetadata(request);
    async function firstPayload(blocks: PayloadRow[]): Promise<PayloadRow | undefined> {
        if (blocks.length < 2) return blocks[0];
        const ordered = await Promise.all(blocks.map(async block => {
            const index = await request<number>("/api/block/getBlockIndex", { id: block.id });
            if (typeof index !== "number") throw new Error("Could not read display block order.");
            return { block, index };
        }));
        ordered.sort((a, b) => a.index - b.index);
        return ordered[0].block;
    }

    async function query<T>(stmt: string): Promise<T[]> {
        return await request<T[]>("/api/query/sql", { stmt }) ?? [];
    }

    async function readVaultIndex(): Promise<{ nodes: VaultNode[]; edges: VaultEdge[]; geometry: VaultGeometry }> {
        const [documents, payloads, references, markdownLinks] = await Promise.all([
            query<DocumentRow>("SELECT id, content, box, path, tag FROM blocks WHERE type = 'd' ORDER BY box, path LIMIT -1"),
            query<PayloadRow>(`SELECT id, root_id, type, content FROM blocks
                WHERE (type = 'custom' AND substr(markdown, 1, 19) = ';;;ontology/openui' || char(10))
                   OR (type = 'c' AND substr(markdown, 1, 6) = '\`\`\`d2' || char(10)) LIMIT -1`),
            query<ReferenceRow>("SELECT DISTINCT root_id AS source, def_block_root_id AS target FROM refs LIMIT -1"),
            query<ReferenceRow>(`SELECT DISTINCT s.root_id AS source, b.root_id AS target FROM spans s
                JOIN blocks b ON b.id = substr(s.markdown, instr(s.markdown, '${blockLink}') + length('${blockLink}'), 22)
                WHERE instr(' ' || s.type || ' ', ' a ') > 0 AND instr(s.markdown, '${blockLink}') > 0 LIMIT -1`),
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
            const { geometry: saved, icon } = await readNodeMetadata(doc.id);
            if (saved) geometry[doc.id] = saved;
            const payload = await firstPayload(payloads.filter(block => block.root_id === doc.id));
            const node = { id: doc.id, label: doc.content, parentId, icon, nodeType: readNodeType(doc.tag.split("#")) };
            if (!payload) return node;
            const block = { blockId: payload.id, source: payload.content };
            return payload.type === "c" ? { ...node, d2: block } : { ...node, prefab: { type: "openui", ...block } };
        }));
        for (const ref of [...references, ...markdownLinks]) add("reference", ref.source, ref.target);
    return { nodes, edges: [...edges.values()], geometry };
    }
    return readVaultIndex;
}
