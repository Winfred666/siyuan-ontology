import { fetchSyncPost, type Plugin } from "siyuan";
import { PendingDecision, PendingId, TargetId, type PendingBatch, type PendingItem } from "../../contracts/pending-batch";
import { BATCH_ID, CLEAR_REVIEW, REVIEW_ATTRIBUTES } from "./agent-snapshot";
import { diffText } from "./agent-text-diff";
import { pluginBackend } from "./backend";

export const activeItems = (batch: PendingBatch) => batch.items.filter(item => item.decision.status === "pending");

export async function listActive(plugin: Plugin, id?: string) {
    const api = pluginBackend(plugin);
    const batches = id === undefined ? await api.listPendingBatches() : [await api.getPendingBatch(PendingId.parse(id))];
    return batches.map(batch => ({ ...batch, items: activeItems(batch) })).filter(batch => batch.items.length);
}

export const canReject = (item: PendingItem) => !item.item_id.startsWith("tree-");
const deleted = (item: PendingItem) => item.target.action === "delete_document"
    || (item.target.action === "delete_block" && !canReject(item));

function targetIds(items: PendingItem[]) {
    const ids = new Set(items.map(({ target }) => TargetId.parse(target.id)));
    return [...ids].map(id => `'${id}'`).join(",");
}

function deletedLabels(plugin: Plugin, batch: PendingBatch) {
    if (batch.items.some(deleted)) return pluginBackend(plugin).getPendingLabels(batch.batch_id);
}

export async function listPendingCards(plugin: Plugin, active?: PendingBatch[]) {
    const batches = active ?? await listActive(plugin);
    const ids = targetIds(batches.flatMap(batch => batch.items).filter(item => !deleted(item)));
    const sourceIds = batches.map(batch => batch.agent_ontology_doc_uri?.split("/").at(-1));
    const documents = [...new Set(sourceIds.filter(id => id !== undefined))];
    const attrs = documents.length ? fetchSyncPost("/api/attr/batchGetBlockAttrs", { ids: documents }).catch(() => undefined) : undefined;
    const paths = new Map<string, string>();
    if (ids) {
        const result = await fetchSyncPost("/api/query/sql", {
            stmt: `SELECT id, hpath FROM blocks WHERE id IN (${ids}) LIMIT -1`,
        }).catch(() => undefined);
        if (result?.code === 0) for (const row of result.data ?? []) {
            if (typeof row?.id === "string" && typeof row.hpath === "string") paths.set(row.id, row.hpath);
        }
    }
    const sources = await attrs;
    return Promise.all(batches.map(async (batch, index) => {
        const id = sourceIds[index];
        const doc = id && sources?.code === 0 ? sources.data[id] : undefined;
        const source = doc?.type === "doc" ? { title: doc.title, icon: doc.icon } : undefined;
        const labels = await deletedLabels(plugin, batch)?.catch(() => undefined);
        const parents = new Set<string>();
        const items = batch.items.map(item => {
            const path = labels?.[item.item_id] || paths.get(item.target.id);
            const parent = path && (path.substring(0, path.lastIndexOf("/")) || "/");
            if (parent) parents.add(parent);
            return { ...item, folder: parent?.split("/", 3).join("/") ?? "" };
        });
        const folders: string[][] = [];
        for (const parent of parents) {
            parent.split("/").filter(Boolean).forEach((name, depth) => {
                (folders[depth] ??= []).push(name);
            });
        }
        const names = new Set(folders.reverse().flat());
        if (parents.has("/")) names.add("/");
        const summary = names.size ? `${batch.items.length} in ${[...names].join(", ")}` : String(batch.items.length);
        return { ...batch, items, summary, source };
    }));
}

export function filterPendingCards(cards: Awaited<ReturnType<typeof listPendingCards>>, folder: string) {
    if (!folder) return cards;
    return cards.flatMap(card => {
        const items = card.items.filter(item => item.folder === folder);
        return items.length ? [{ ...card, items, summary: `${items.length} in ${folder}` }] : [];
    });
}

export async function reviewChanges(plugin: Plugin, batch: PendingBatch) {
    const needsBaseline = batch.items.some(item => canReject(item) && item.target.action !== "new_block");
    const [result, baselines, labels] = await Promise.all([fetchSyncPost("/api/query/sql", {
        stmt: `SELECT b.id, b.markdown, b.hpath, a.value AS owner
            FROM blocks b LEFT JOIN attributes a ON a.block_id=b.id AND a.name='custom-ontology-batch-id'
            WHERE b.id IN (${targetIds(batch.items)}) LIMIT -1`,
    }), needsBaseline ? pluginBackend(plugin).getPendingBaselines(batch.batch_id) : undefined,
    deletedLabels(plugin, batch)]);
    if (result.code !== 0 || result.truncated) throw new Error(result.msg || "Could not load all Pending targets.");
    type Block = { id: string; markdown: string; hpath: string; owner: string };
    const rows = new Map(((result.data ?? []) as Block[]).map(row => [row.id, row]));
    return batch.items.map(item => {
        const { target, item_id } = item;
        const { id, action } = target;
        const block = rows.get(id);
        const change = { ...item, label: labels?.[item_id] || block?.hpath || id, navigable: !!block && !deleted(item) };
        if (!block || !canReject(item)) return change;
        if (block.owner !== batch.batch_id) return { ...change, error: "Target replaced. Refresh Pending." };
        const before = action === "new_block" ? "" : baselines?.[item_id];
        if (before === undefined) return { ...change, error: "Original Markdown unavailable. Refresh Pending." };
        const after = block.markdown;
        return { ...change, before, after, diff: diffText(before, after) };
    });
}

export type Change = Awaited<ReturnType<typeof reviewChanges>>[number];

export async function decide(plugin: Plugin, input: PendingDecision) {
    const request = PendingDecision.parse(input);
    const [batch] = await listActive(plugin, request.batch_id);
    const selected = batch?.items.filter(item => request.item_ids.includes(item.item_id)) ?? [];
    if (selected.length !== request.item_ids.length) throw new Error("Selection changed. Review the remaining items.");
    if (request.decision === "reject") {
        request.item_ids = selected.filter(canReject).map(item => item.item_id);
        if (!request.item_ids.length) throw new Error("Already applied. Accept to dismiss.");
    }
    return pluginBackend(plugin).decidePendingBatch(request);
}

export function inlineItems(batches: PendingBatch[]) {
    const blocks = new Map<string, { batch: string; item: PendingItem }>();
    for (const batch of batches) for (const item of batch.items) {
        if (canReject(item)) blocks.set(item.target.id, { batch: batch.batch_id, item });
    }
    return blocks;
}

type Selection = string | Pick<PendingBatch, "batch_id" | "items">;

function selectCurrent(batches: PendingBatch[], selection: Selection, decision: PendingDecision["decision"]) {
    if (typeof selection === "string") {
        const current = inlineItems(batches).get(selection);
        if (current) return { batch_id: current.batch, item_ids: [current.item.item_id], decision };
        return;
    }
    const { batch_id, items } = selection;
    const batch = batches.find(batch => batch.batch_id === batch_id);
    const shown = new Set(items.map(item => canReject(item) ? item.target.id : item.item_id));
    const item_ids = batch?.items.filter(item => canReject(item)
        ? shown.has(item.target.id)
        : decision === "accept" && shown.has(item.item_id)).map(item => item.item_id);
    if (item_ids?.length) return { batch_id, item_ids, decision };
}

async function clearOrphanedReview(plugin: Plugin, selection: Selection, shownBatch?: string) {
    const owner = typeof selection === "string" ? shownBatch : selection.batch_id;
    const ids = typeof selection === "string" ? [selection] : selection.items.filter(canReject).map(item => item.target.id);
    if (!ids.length) return;
    const result = await fetchSyncPost("/api/attr/batchGetBlockAttrs", { ids });
    if (result.code !== 0 || !result.data) throw new Error(result.msg || "Could not read block attributes.");
    const marked = ids.filter(id => {
        const attrs = result.data[id];
        return attrs && (!attrs[BATCH_ID] || attrs[BATCH_ID] === owner) && REVIEW_ATTRIBUTES.some(key => attrs[key]);
    });
    if (!marked.length) return;
    const batches = await listActive(plugin);
    if (batches.some(batch => batch.batch_id === owner)) return;
    const live = inlineItems(batches);
    await Promise.all(marked.map(async id => {
        if (live.has(id)) return;
        const cleared = await fetchSyncPost("/api/attr/setBlockAttrs", { id, attrs: CLEAR_REVIEW });
        if (cleared.code !== 0) throw new Error(cleared.msg || "Could not clear review attributes.");
    }));
}

export async function decideVisible(plugin: Plugin, selection: Selection, decision: PendingDecision["decision"], shownBatch?: string) {
    const resolve = async () => {
        const batches = await listActive(plugin);
        const request = selectCurrent(batches, selection, decision);
        if (!request && decision === "accept") await clearOrphanedReview(plugin, selection, shownBatch);
        return request;
    };
    const request = await resolve();
    if (!request) return;
    const result = await pluginBackend(plugin).decidePendingBatch(request).catch(async reason => {
        const current = await resolve();
        if (current?.item_ids.some(id => request.item_ids.includes(id))) throw reason;
    });
    if (typeof selection === "string") {
        const outcome = result?.items.find(item => item.item_id === request.item_ids[0])?.decision;
        if (outcome?.status === "pending" && outcome.error) throw new Error(outcome.error);
    }
}
