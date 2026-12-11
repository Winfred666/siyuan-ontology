import { freeRectangle, planGeometry, validGeometry, type LayoutOptions, type Rectangle } from "../../backend_core/geometry";
import { agentMarkdown, agentURI, nativeID, createAgentNotes } from "./agent-notes";
import { createNodeMetadata } from "./node-type";
import type { createKernelRequest } from "./api";

interface Document { id: string; box: string; path: string; hpath: string }
export function createAgentCanvas(request: ReturnType<typeof createKernelRequest>, notes: ReturnType<typeof createAgentNotes>) {
    const { readNodeMetadata } = createNodeMetadata(request);
    const parent = (doc: Document) => doc.path.slice(0, doc.path.lastIndexOf("/"));
    async function document(id: string) {
        const docs = await request<Document[]>("/api/query/sql", { stmt: `SELECT id, box, path, hpath FROM blocks WHERE type='d' AND id='${nativeID(id)}'` });
        if (!docs?.[0]) throw new Error("Canvas nodes must be native documents.");
        return docs[0];
    }
    async function geometry(id: string): Promise<Rectangle> {
        const { geometry } = await readNodeMetadata(id);
        if (!geometry) throw new Error(`Save canvas geometry for ${id} first.`);
        return geometry;
    }
    async function peers(doc: Document) {
        const docs = await request<Document[]>("/api/query/sql", { stmt: `SELECT id, box, path, hpath FROM blocks WHERE type='d' AND box='${nativeID(doc.box)}' LIMIT -1` });
        return docs.filter(other => parent(doc) === parent(other));
    }
    async function apply(updates: Record<string, Rectangle>, uri: string) {
        const applied: string[] = [];
        try {
            for (const [id, rect] of Object.entries(updates)) {
                if (!validGeometry(rect)) throw new Error("Canvas coordinates must be finite and sizes positive.");
                await notes.metadata(id, { "custom-canvas": `${rect.x},${rect.y},${rect.width},${rect.height}` }, uri);
                applied.push(id);
                await notes.flush();
                if (JSON.stringify(await geometry(id)) !== JSON.stringify(rect)) throw new Error("Native geometry read-back differs.");
            }
            return { geometry_applied: applied, geometry: updates, warnings: [] };
        } catch (error) { return { geometry_applied: applied, error: String(error), guidance: "Read current geometry before retrying; writes may be partially applied." }; }
    }
    async function layout(input: LayoutOptions & { node_ids: string[]; near?: string; agent_uri: string }) {
        agentURI(input.agent_uri);
        if (!input.node_ids.length || new Set(input.node_ids).size !== input.node_ids.length || input.node_ids.includes(input.near ?? "")) throw new Error("Select distinct nodes; anchor must be outside selection.");
        await notes.flush();
        const docs = await Promise.all([...input.node_ids, ...(input.near ? [input.near] : [])].map(document));
        if (docs.some(doc => doc.box !== docs[0].box || parent(doc) !== parent(docs[0]))) throw new Error("Selection and anchor must share a notebook and native parent.");
        const rects = await Promise.all(input.node_ids.map(geometry));
        const anchor = input.near ? await geometry(input.near) : undefined;
        const obstacles = ["pack", "stack"].includes(input.action)
            ? await Promise.all((await peers(docs[0])).filter(doc => !input.node_ids.includes(doc.id)).map(doc => geometry(doc.id))) : [];
        const planned = planGeometry(rects, input, obstacles, anchor);
        return apply(Object.fromEntries(input.node_ids.map((id, i) => [id, planned[i]])), input.agent_uri);
    }
    async function create(input: { notebook: string; path: string; markdown: string; near: string; agent_uri: string; gap?: number; side?: "right" | "below" | "left" | "above"; block_limit?: number }) {
        const uri = agentURI(input.agent_uri), markdown = agentMarkdown(input.markdown), gap = input.gap ?? 24;
        if (!Number.isFinite(gap) || gap < 0) throw new Error("gap must be finite and nonnegative.");
        if (!/^\/(?:[^/]+\/)*[^/]+$/.test(input.path) || input.path.split("/").some(part => [".", ".."].includes(part))) throw new Error("Use a canonical absolute native title path.");
        await notes.flush();
        const anchor = await document(input.near), siblings = await peers(anchor);
        if (input.notebook !== anchor.box || input.path.slice(0, input.path.lastIndexOf("/")) !== anchor.hpath.slice(0, anchor.hpath.lastIndexOf("/"))) throw new Error("New document must share the anchor notebook and title parent.");
        if (siblings.some(doc => doc.hpath === input.path)) throw new Error("Document already exists; use note_write.");
        const near = await geometry(anchor.id), obstacles = await Promise.all(siblings.map(doc => geometry(doc.id)));
        const side = input.side ?? "right";
        const x = side === "right" ? near.x + near.width + gap : side === "left" ? near.x - 60 - gap : near.x;
        const y = side === "below" ? near.y + near.height + gap : side === "above" ? near.y - 60 - gap : near.y;
        const rect = freeRectangle({ x, y, width: 60, height: 60 }, obstacles, gap, side);
        const id = await request<string>("/api/filetree/createDocWithMd", { notebook: input.notebook, path: input.path, markdown });
        try {
            const audit = await notes.tagNew(id, uri, input.block_limit);
            return { id, write_applied: true, ...await apply({ [id]: rect }, uri), ...audit };
        } catch (error) { return { id, write_applied: true, error: String(error), guidance: "Document created; inspect provenance before retrying." }; }
    }
    return { geometry, apply, layout, create, document };
}
