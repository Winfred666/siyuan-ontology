import type { PendingItem, WriteBatch } from "../../contracts/pending-batch";
import type { createKernelRequest } from "./api";
import { AGENT_URI, BEFORE_AGENT, NEW_BLOCK, nativeID, type createAgentNotes } from "./host_capa/notes";

export const BATCH_ID = "custom-ontology-batch-id";
export const PRIOR_URI = "custom-ontology-before-agent-uri";
type Structural = Extract<WriteBatch["operations"][number], { action: "move_document" | "delete_document" }>;
type Notes = ReturnType<typeof createAgentNotes>;
interface Row { id: string; type: string; box: string; path: string; parent_id: string; hash: string; markdown: string; content: string; conflict: number }

function revision(row: Row, tree?: string) {
    const content = row.type === "d" ? row.content : row.markdown;
    const value = JSON.stringify([row.box, row.path, row.parent_id, row.type, tree ? [row.hash, tree] : content]);
    let hash = 0xcbf29ce484222325n;
    for (let i = 0; i < value.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(value.charCodeAt(i))) * 0x100000001b3n);
    return "-" + hash.toString(36);
}

export function createPendingTargets(request: ReturnType<typeof createKernelRequest>, notes: Notes) {
    const query = async (stmt: string) => await request<Row[]>("/api/query/sql", { stmt }) ?? [];
    const patch = (id: string, attrs: Record<string, string>) => request("/api/attr/setBlockAttrs", { id, attrs });

    async function versions(ids: string[], tree?: string) {
        if (!ids.length) return new Map<string, string>();
        const rows = await query(`SELECT id, type, box, path, parent_id, ${tree ? "hash" : "markdown, content"} FROM blocks WHERE id IN (${ids.map(id => `'${nativeID(id)}'`).join(",")}) LIMIT -1`);
        if (rows.length !== ids.length) throw new Error("A reviewed block is missing.");
        return new Map(rows.map(row => [row.id, revision(row, tree)]));
    }

    async function subtree(id: string) {
        const rows = await query(`SELECT b.id, b.type, b.box, b.path, b.parent_id, b.hash,
            EXISTS (SELECT 1 FROM attributes a WHERE a.block_id=b.id AND a.value!=''
                AND a.name IN ('${BEFORE_AGENT}', '${BATCH_ID}')) AS conflict
            FROM blocks b JOIN blocks root ON root.id='${nativeID(id)}' AND root.type='d'
            AND b.box=root.box AND (b.root_id=root.id OR b.path LIKE substr(root.path,1,length(root.path)-3)||'/%')
            ORDER BY b.id LIMIT -1`);
        if (!rows.some(row => row.id === id)) throw new Error("Expected an existing document root.");
        return rows.filter(row => row.id !== id);
    }

    async function preview(operation: Structural) {
        const rows = await subtree(operation.id);
        if (rows.some(row => row.conflict)) throw new Error("Resolve conflicting Pending edits in this subtree first.");
        const descendant_ids = rows.filter(row => row.type === "d").map(row => row.id);
        let destination: string | undefined;
        if (operation.action === "move_document") {
            const id = operation.destination_id;
            if (id === operation.id || descendant_ids.includes(id)) throw new Error("Cannot move a document into itself or a descendant.");
            const [parent] = await query(`SELECT box, path FROM blocks WHERE type='d' AND id='${nativeID(id)}'`);
            if (parent) destination = parent.box + parent.path;
            else {
                const { notebooks } = await request<{ notebooks: { id: string; closed: boolean }[] }>("/api/notebook/lsNotebooks", {});
                if (!notebooks.some(box => box.id === id && !box.closed)) throw new Error("Expected an open destination notebook or document.");
                destination = id;
            }
        }
        const tree = JSON.stringify([destination, rows.map(row => [row.id, row.parent_id, row.hash, row.type === "d" ? row.path : undefined])]);
        return { target: { ...operation, descendant_ids }, tree };
    }

    async function markdown(id: string) {
        const [row] = await request<{ markdown: string }[]>("/api/query/sql", {
            stmt: `SELECT markdown FROM blocks WHERE id='${nativeID(id)}'`,
        });
        if (typeof row?.markdown !== "string") throw new Error("Cannot read original Markdown.");
        return row.markdown;
    }

    async function resolveContent(id: string, attrs: Record<string, string>, accept: boolean, unchanged: boolean) {
        const clear: Record<string, string> = { [BEFORE_AGENT]: "", [BATCH_ID]: "", [PRIOR_URI]: "" };
        if (!accept) {
            clear[AGENT_URI] = attrs[PRIOR_URI] ?? "";
            const before = attrs[BEFORE_AGENT] === "\u200b" ? "" : attrs[BEFORE_AGENT];
            if (unchanged && await markdown(id) !== before) {
                await request("/api/block/updateBlock", { id, dataType: "markdown", data: before });
                for (const [key, value] of Object.entries(attrs)) {
                    if (!(key in clear) && !["id", "updated", "tabs-active-id"].includes(key)) clear[key] = value.replace(/\n/g, "_esc_newline_");
                }
            }
        }
        await patch(id, clear);
    }

    async function rejectNew(item: PendingItem, selected: PendingItem[], batchId: string) {
        const { id, action } = item.target;
        const document = action === "new_document";
        const children = document ? (await subtree(id)).map(row => row.id) : [...(await notes.snapshot(id)).keys()].filter(child => child !== id);
        const covered: PendingItem[] = [];
        if (children.length) {
            const current = await versions(children);
            for (const child of children) {
                const owned = selected.find(other => other.target.id === child && other.target.action === "new_block" && other.decision.status === "pending");
                if (!owned || !owned.item_id.endsWith(current.get(child)!) || (await notes.attrs(child))[BATCH_ID] !== batchId) {
                    throw new Error("New parent contains changed or unselected children. Review them before rejecting the parent.");
                }
                covered.push(owned);
            }
        }
        await request(document ? "/api/filetree/removeDocByID" : "/api/block/deleteBlock", { id });
        return covered;
    }

    async function decide(item: PendingItem, accept: boolean, batch: { batch_id: string; agent_uri: string },
        selected: PendingItem[]): Promise<PendingItem[]> {
        const { target } = item;
        const { id } = target;
        await notes.flush();
        const attrs = await notes.attrs(id);
        const structural = target.action === "move_document" || target.action === "delete_document";
        if (!attrs[BATCH_ID] && (structural ? !accept : !attrs[BEFORE_AGENT])) return [];
        if (attrs[BATCH_ID] !== batch.batch_id) throw new Error("Stale decision: batch no longer owns this target.");
        if (structural && !accept) {
            await patch(id, { [BATCH_ID]: "" });
            return [];
        }
        const tree = structural ? (await preview(target)).tree : undefined;
        const unchanged = item.item_id.endsWith((await versions([id], tree)).get(id)!);
        if (structural) {
            if (attrs[BEFORE_AGENT] || !unchanged) {
                throw new Error("Document subtree or destination changed. Review a new proposal.");
            }
            if (target.action === "delete_document") await request("/api/filetree/removeDocByID", { id });
            else {
                await request("/api/filetree/moveDocsByID", { fromIDs: [id], toID: target.destination_id });
                await patch(id, { [BATCH_ID]: "", [AGENT_URI]: batch.agent_uri });
            }
        } else {
            const created = target.action === "new_document" || target.action === "new_block";
            if (unchanged && (!attrs[BEFORE_AGENT] || created !== (attrs[BEFORE_AGENT] === NEW_BLOCK))) throw new Error("Missing or replaced review baseline.");
            if (unchanged && !accept && created) return rejectNew(item, selected, batch.batch_id);
            if (unchanged && accept && target.action === "delete_block") await request("/api/block/deleteBlock", { id });
            else await resolveContent(id, attrs, accept, unchanged);
        }
        return [];
    }

    return { preview, versions, markdown, patch, decide };
}
