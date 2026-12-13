import type { ISiyuan } from "siyuan/kernel";
import { PendingBatch, PendingDecision, PendingId, WriteBatch, type PendingItem, type WriteBatchResult } from "../../contracts/pending-batch";
import { createKernelRequest } from "./api";
import { createAgentCanvas } from "./host_capa/canvas";
import { AGENT_URI, BEFORE_AGENT, createAgentNotes, DELETE_BLOCK, NEW_BLOCK } from "./host_capa/notes";
import { BATCH_ID, createPendingTargets, PRIOR_URI } from "./pending-targets";

const DIRECTORY = "pending-batches";
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const active = (item: PendingItem) => item.decision.status === "pending";
type Baseline = { id: string; markdown: string; uri: string };
type Operation = WriteBatch["operations"][number];
type Target = PendingItem["target"];
type Warnings = Awaited<ReturnType<ReturnType<typeof createAgentNotes>["write"]>>["warnings"];

function createPendingBatches(api: ISiyuan) {
    const request = createKernelRequest(api);
    const notes = createAgentNotes(request, api.storage);
    const canvas = createAgentCanvas(request, notes);
    const native = createPendingTargets(request, notes);
    let running = Promise.resolve();

    function serialize<T>(run: () => Promise<T>) {
        const result = running.then(run);
        running = result.then(() => {}, () => {});
        return result;
    }

    async function read(id: string): Promise<PendingBatch> {
        const data = await api.storage.get(`${DIRECTORY}/${PendingId.parse(id)}.json`);
        const batch = PendingBatch.parse(await data.json());
        if (batch.batch_id !== id) throw new Error("Pending batch identity mismatch.");
        return batch;
    }

    function save(batch: PendingBatch) {
        const path = `${DIRECTORY}/${batch.batch_id}.json`;
        return batch.items.some(active) ? api.storage.put(path, JSON.stringify(batch)) : api.storage.remove(path);
    }

    async function review(id: string) {
        const batch = await read(id);
        const baselines: Record<string, string> = {};
        let changed = false;
        for (const item of batch.items.filter(active)) {
            const attrs = await notes.attrs(item.target.id);
            if (attrs[BATCH_ID] === id && attrs[BEFORE_AGENT]) {
                const before = attrs[BEFORE_AGENT];
                baselines[item.item_id] = before === NEW_BLOCK || before === "\u200b" ? "" : before;
            } else if (!attrs[BATCH_ID] && !attrs[BEFORE_AGENT]) {
                item.decision = { status: "accepted" };
                changed = true;
            }
        }
        if (changed) await save(batch);
        return { batch, baselines };
    }

    async function open({ batch_id, agent_uri, reason }: WriteBatch): Promise<PendingBatch> {
        if (batch_id) {
            const record = await read(batch_id);
            if (!record.items.some(active) || record.agent_uri !== agent_uri || record.reason !== reason) {
                throw new Error("Continue an open batch with its original agent session and reason.");
            }
            return record;
        }
        const id = newId();
        return { batch_id: id, batch_uri: `siyuan://plugins/ontology/pending?batch=${id}`, agent_uri, reason, items: [] };
    }

    async function original(record: PendingBatch, op: Operation) {
        if (!("id" in op)) return {};
        const attrs = await notes.attrs(op.id);
        const id = attrs[BATCH_ID];
        const structural = op.action === "move_document" || op.action === "delete_document";
        if (attrs[BEFORE_AGENT] && (!id || structural)) throw new Error("Resolve the pending content on this target first.");
        const before = structural ? undefined : {
            id: op.id,
            markdown: attrs[BEFORE_AGENT] || await native.markdown(op.id) || "\u200b",
            uri: (id ? attrs[PRIOR_URI] : attrs[AGENT_URI]) ?? "",
        };
        if (!id) return { before };
        if (id !== record.batch_id && !(await api.storage.list(DIRECTORY)).some(file => file.name === id + ".json")) return { before };
        const previous = id === record.batch_id ? record : await read(id);
        const item = previous.items.find(item => active(item) && item.target.id === op.id);
        if (!item) throw new Error("Stale batch link: no matching Pending item.");
        return { prior: { previous, item }, before };
    }

    async function propose(op: Operation, agent_uri: string, warn: (warnings: Warnings) => void, before?: Baseline) {
        const targets: Target[] = [];
        if (op.action === "move_document" || op.action === "delete_document") {
            const { target, tree } = await native.preview(op);
            targets.push(target);
            return { targets, ids: [op.id], tree };
        }
        if (op.action === "create_node") {
            const created = await canvas.create({ ...op, agent_uri });
            if (!("tagged" in created) || created.error) {
                if ("tagged" in created) {
                    for (const id of created.tagged) await native.patch(id, { [BEFORE_AGENT]: "", [AGENT_URI]: "" });
                    await notes.flush();
                }
                throw new Error(`Document ${created.id} was created. ${created.error} ${created.guidance}`);
            }
            warn(created.warnings);
            for (const id of created.tagged) targets.push(id === created.id
                ? { action: "new_document", id, descendant_ids: [] } : { action: "new_block", id });
            return { targets, ids: created.tagged };
        }
        const id = "parentID" in op ? op.parentID : "previousID" in op ? op.previousID : op.id;
        const result = await notes.write({ ...op, id, agent_uri });
        if (result.error) throw new Error(`${result.error} ${result.guidance}`);
        warn(result.warnings);
        const staging: Record<string, string> = result.staging;
        for (const id of result.tagged) {
            let stage = staging[id];
            if (before?.id === id && before.markdown !== NEW_BLOCK) {
                if ((await native.markdown(id) || "\u200b") === before.markdown && op.action !== "delete") {
                    await native.patch(id, { [BATCH_ID]: "", [BEFORE_AGENT]: "", [PRIOR_URI]: "", [AGENT_URI]: before.uri });
                    continue;
                }
                stage = op.action === "delete" ? DELETE_BLOCK : stage || "modified";
            }
            if (stage) targets.push({ id, action: stage === NEW_BLOCK ? "new_block" : stage === DELETE_BLOCK ? "delete_block" : "edit_block" });
        }
        return { targets, ids: result.deleted ?? result.tagged };
    }

    async function apply(batch: PendingBatch, op: Operation, warn: (warnings: Warnings) => void): Promise<WriteBatchResult["results"][number]> {
        await notes.flush();
        const { prior, before } = await original(batch, op);
        const change = await propose(op, batch.agent_uri, warn, before);
        for (const { id } of change.targets) {
            const attrs: Record<string, string> = { [BATCH_ID]: batch.batch_id };
            if (before?.id === id) {
                attrs[BEFORE_AGENT] = before.markdown.replace(/\n/g, "_esc_newline_");
                attrs[PRIOR_URI] = before.uri;
            }
            await native.patch(id, attrs);
        }
        await notes.flush();
        const versions = await native.versions(change.targets.map(target => target.id), change.tree);
        const items: PendingItem[] = change.targets.map(target => ({
            target, item_id: newId() + versions.get(target.id), decision: { status: "pending" },
        }));
        if (prior) {
            const { previous, item } = prior;
            const replacement = items.find(next => next.target.id === item.target.id);
            if (previous === batch || !replacement) previous.items.splice(previous.items.indexOf(item), 1);
            else item.decision = { status: "superseded", superseded_by: { batch_id: batch.batch_id, item_id: replacement.item_id } };
        }
        batch.items.push(...items);
        if (items.length || prior?.previous === batch) await save(batch);
        if (prior && prior.previous !== batch) await save(prior.previous);
        return { status: change.tree !== undefined ? "staged" : "applied", block_ids: change.ids, item_ids: items.map(item => item.item_id) };
    }

    function writeBatch(input: WriteBatch, onWarnings?: (index: number, warnings: Warnings) => void): Promise<WriteBatchResult> {
        return serialize(async () => {
            const parsed = WriteBatch.parse(input);
            for (const op of parsed.operations) if ("markdown" in op) await notes.validateMarkdown(op.markdown);
            const record = await open(parsed);
            const results: WriteBatchResult["results"] = [];
            for (const [index, op] of parsed.operations.entries()) {
                try { results.push(await apply(record, op, warnings => onWarnings?.(index, warnings))); }
                catch (error) { results.push({ status: "failed", error: message(error) }); }
            }
            const remaining = new Set(record.items.filter(active).map(item => item.item_id));
            for (const result of results) if (result.status !== "failed") result.item_ids = result.item_ids.filter(id => remaining.has(id));
            const { batch_id, batch_uri } = record;
            return { batch_id, batch_uri, results };
        });
    }

    function listPendingBatches(): Promise<PendingBatch[]> {
        return serialize(async () => {
            if (!(await api.storage.list("")).some(entry => entry.name === DIRECTORY)) return [];
            const files = (await api.storage.list(DIRECTORY)).filter(file => file.name.endsWith(".json"));
            const batches: PendingBatch[] = [];
            for (const file of files.sort((a, b) => a.updated - b.updated)) {
                const { batch } = await review(file.name.slice(0, -5));
                if (batch.items.some(active)) batches.push(batch);
            }
            return batches;
        });
    }

    function decidePendingBatch(input: PendingDecision): Promise<PendingBatch> {
        return serialize(async () => {
            const { batch_id, item_ids, decision } = PendingDecision.parse(input);
            const record = await read(batch_id);
            const selected = record.items.filter(item => active(item) && item_ids.includes(item.item_id));
            if (selected.length !== item_ids.length) throw new Error("Stale or duplicate selection. Reload Pending before deciding.");
            const accept = decision === "accept";
            for (const item of selected) {
                if (!active(item)) continue;
                try {
                    const covered = await native.decide(item, accept, record, selected);
                    for (const resolved of [item, ...covered]) {
                        resolved.decision = { status: accept ? "accepted" : "rejected" };
                    }
                } catch (error) {
                    item.decision = { status: "pending", error: message(error) };
                }
                await save(record);
            }
            await notes.flush();
            return record;
        });
    }

    return {
        writeBatch, listPendingBatches, decidePendingBatch,
        getPendingBatch: (id: string) => serialize(async () => (await review(id)).batch),
        getPendingBaselines: (id: string) => serialize(async () => (await review(id)).baselines),
    };
}

const services = new WeakMap<ISiyuan, ReturnType<typeof createPendingBatches>>();
export function pendingBatches(api: ISiyuan) {
    let service = services.get(api);
    if (!service) {
        service = createPendingBatches(api);
        services.set(api, service);
    }
    return service;
}
