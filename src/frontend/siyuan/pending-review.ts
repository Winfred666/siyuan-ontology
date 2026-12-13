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

export async function reviewChanges(plugin: Plugin, batch: PendingBatch) {
    const ids = new Set(batch.items.map(({ target }) => TargetId.parse(target.id)));
    const needsBaseline = batch.items.some(item => canReject(item) && item.target.action !== "new_block");
    const [result, baselines, labels] = await Promise.all([fetchSyncPost("/api/query/sql", {
        stmt: `SELECT b.id, b.markdown, b.hpath, a.value AS owner
            FROM blocks b LEFT JOIN attributes a ON a.block_id=b.id AND a.name='custom-ontology-batch-id'
            WHERE b.id IN (${[...ids].map(id => `'${id}'`).join(",")}) LIMIT -1`,
    }), needsBaseline ? pluginBackend(plugin).getPendingBaselines(batch.batch_id) : undefined,
    batch.items.some(deleted) ? pluginBackend(plugin).getPendingLabels(batch.batch_id) : undefined]);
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
