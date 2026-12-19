import { fetchSyncPost, type Plugin } from "siyuan";
import { PendingDecision, PendingId, TargetId, type PendingBatch, type PendingItem } from "../../contracts/pending-batch";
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

export async function listPendingCards(plugin: Plugin) {
    const batches = await listActive(plugin);
    const ids = targetIds(batches.flatMap(batch => batch.items).filter(item => !deleted(item)));
    const sourceIds = batches.map(batch => batch.agent_ontology_doc_uri?.slice("siyuan://blocks/".length));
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

export function inlineReview(plugin: Plugin, batch: string, id: string, refresh: () => void) {
    const selected = listActive(plugin, batch).then(([current]) =>
        current?.items.find(item => item.target.id === id && canReject(item))?.item_id).catch(() => undefined);
    return { batch, id, async apply(decision: PendingDecision["decision"]) {
        try {
            const item_id = await selected;
            if (!item_id) throw new Error("Selection changed. Review the remaining items.");
            const result = await decide(plugin, { batch_id: batch, item_ids: [item_id], decision });
            const outcome = result.items.find(item => item.item_id === item_id)?.decision;
            if (outcome?.status === "pending" && outcome.error) throw new Error(outcome.error);
        } finally { refresh(); }
    } };
}
