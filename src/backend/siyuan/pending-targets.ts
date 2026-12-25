import type { PendingItem, WriteBatch } from "../../contracts/pending-batch";
import type { createKernelRequest } from "./api";
import { AGENT_URI, BEFORE_AGENT, NEW_BLOCK, nativeID, type createAgentNotes } from "./host_capa/notes";

export const BATCH_ID = "custom-ontology-batch-id";
export const PRIOR_URI = "custom-ontology-before-agent-uri";
export const CLEAR_REVIEW = { [BEFORE_AGENT]: "", [BATCH_ID]: "", [PRIOR_URI]: "" };
type BlockOperation = Exclude<WriteBatch["operations"][number], { action: "create_node" | "move_document" | "delete_document" }>;
type Notes = ReturnType<typeof createAgentNotes>;
interface Row { id: string; type: string; path: string; hpath: string; markdown: string }

export function validBaseline(target: PendingItem["target"], before: string) {
    return !!before && (target.action === "new_block") === (before === NEW_BLOCK);
}

function revision(data: unknown[]) {
    const value = JSON.stringify(data);
    let hash = 0xcbf29ce484222325n;
    for (let i = 0; i < value.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(i))) * 0x100000001b3n);
    return "-" + hash.toString(36);
}

export function createPendingTargets(request: ReturnType<typeof createKernelRequest>, notes: Notes) {
    const query = async (stmt: string) => await request<Row[]>("/api/query/sql", { stmt }) ?? [];
    const patch = (id: string, attrs: Record<string, string>) => request("/api/attr/setBlockAttrs", { id, attrs });

    async function checkOverlap(op: BlockOperation, items: PendingItem[]) {
        if (!items.length) return;
        const anchor = "parentID" in op ? op.parentID : "previousID" in op ? op.previousID : op.id;
        const ids = items.map(item => item.target.id).filter(id => id !== anchor || "parentID" in op);
        if (!ids.length) return;
        const owners = ids.map(id => `'${nativeID(id)}'`).join(",");
        const target = `'${nativeID(anchor)}'`;
        const [overlap] = await query(`WITH RECURSIVE parents(start,id,parent_id) AS (
            SELECT id,id,parent_id FROM blocks WHERE id IN (${owners},${target})
            UNION SELECT p.start,b.id,b.parent_id FROM parents p JOIN blocks b ON b.id=p.parent_id)
            SELECT id FROM parents WHERE start=${target} AND id IN (${owners})
            ${"id" in op ? `OR start IN (${owners}) AND id=${target}` : ""} LIMIT 1`);
        if (overlap) throw new Error("Overlapping Pending changes. Resolve the parent or child first.");
    }

    async function move(id: string, destination: string) {
        const [parent] = await query(`SELECT path FROM blocks WHERE type='d' AND id='${nativeID(destination)}'`);
        if (parent) {
            if (id === destination || parent.path.split("/").includes(id)) throw new Error("Cannot move a document into itself or a descendant.");
        } else {
            const { notebooks } = await request<{ notebooks: { id: string; closed: boolean }[] }>("/api/notebook/lsNotebooks", {});
            if (!notebooks.some(box => box.id === destination && !box.closed)) throw new Error("Expected an open destination notebook or document.");
        }
        await request("/api/filetree/moveDocsByID", { fromIDs: [id], toID: destination });
    }

    async function inDocumentTree(id: string, items: PendingItem[]) {
        if (!items.length) return new Set<string>();
        const ids = items.map(item => `'${nativeID(item.target.id)}'`).join(",");
        const rows = await query(`SELECT id FROM blocks WHERE id IN (${ids})
            AND (root_id='${nativeID(id)}' OR instr(path,'/${id}/') > 0) LIMIT -1`);
        return new Set(rows.map(row => row.id));
    }

    async function removeTree(id: string, document: boolean) {
        const [row] = await query(`SELECT type,hpath FROM blocks WHERE id='${nativeID(id)}'`);
        if (!row || (row.type === "d") !== document) throw new Error("Invalid deletion target.");
        await request(document ? "/api/filetree/removeDocByID" : "/api/block/deleteBlock", { id });
        return row.hpath;
    }

    async function leaf(id: string) {
        const [row] = await query(`SELECT type,markdown FROM blocks WHERE id='${nativeID(id)}'`);
        if (typeof row?.markdown !== "string") throw new Error("Cannot read original Markdown.");
        return { markdown: row.markdown, version: revision([row.type, row.markdown]) };
    }

    async function resolveContent(id: string, attrs: Record<string, string>, accept: boolean, unchanged: boolean, markdown: string) {
        const clear: Record<string, string> = { ...CLEAR_REVIEW };
        if (!accept) {
            clear[AGENT_URI] = attrs[PRIOR_URI] ?? "";
            const before = attrs[BEFORE_AGENT] === "\u200b" ? "" : attrs[BEFORE_AGENT];
            if (unchanged && markdown !== before) {
                await request("/api/block/updateBlock", { id, dataType: "markdown", data: before });
                for (const [key, value] of Object.entries(attrs)) {
                    if (!(key in clear) && !["id", "updated", "tabs-active-id"].includes(key)) clear[key] = value.replace(/\n/g, "_esc_newline_");
                }
            }
        }
        await patch(id, clear);
    }

    async function decide(item: PendingItem, accept: boolean, batchId: string) {
        const { target, item_id } = item;
        const { id, action } = target;
        await notes.flush();
        const attrs = await notes.attrs(id);
        if (!attrs[BATCH_ID] && !attrs[BEFORE_AGENT]) return;
        if (attrs[BATCH_ID] !== batchId) throw new Error("Stale decision: batch no longer owns this target.");
        const row = await leaf(id);
        const created = action === "new_block";
        const unchanged = item_id.endsWith(row.version);
        if (unchanged && !validBaseline(target, attrs[BEFORE_AGENT])) throw new Error("Missing or replaced review baseline.");
        if (unchanged && (created && !accept || action === "delete_block" && accept)) await request("/api/block/deleteBlock", { id });
        else await resolveContent(id, attrs, accept, unchanged, row.markdown);
    }

    return { move, inDocumentTree, removeTree, checkOverlap, leaf, patch, decide };
}
