import type { ISiyuan } from "siyuan/kernel";
import { PendingBatch, PendingDecision, PendingId, WriteBatch, type PendingItem, type WriteBatchResult } from "../../contracts/pending-batch";
import { createKernelRequest } from "./api";
import { createAgentCanvas } from "./host_capa/canvas";
import { AGENT_URI, BEFORE_AGENT, createAgentNotes, DELETE_BLOCK, NEW_BLOCK } from "./host_capa/notes";
import { BATCH_ID, createPendingTargets, type Version } from "./pending-targets";

const DIRECTORY = "pending-batches";
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const active = (item: PendingItem) => item.decision.status === "pending";
type Operation = WriteBatch["operations"][number];
type Target = PendingItem["target"];
interface BatchRecord { batch: PendingBatch; guards: Record<string, Version> }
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

    async function read(id: string): Promise<BatchRecord> {
        const data = await api.storage.get(`${DIRECTORY}/${PendingId.parse(id)}.json`);
        const { batch, guards } = await data.json() as BatchRecord;
        if (batch.batch_id !== id) throw new Error("Pending batch identity mismatch.");
        return { batch: PendingBatch.parse(batch), guards };
    }

    function save(record: BatchRecord) {
        const { batch_id, items } = record.batch;
        const path = `${DIRECTORY}/${batch_id}.json`;
        return items.some(active) ? api.storage.put(path, JSON.stringify(record)) : api.storage.remove(path);
    }

    async function open({ batch_id, agent_uri, reason }: WriteBatch): Promise<BatchRecord> {
        if (batch_id) {
            const record = await read(batch_id);
            if (!record.batch.items.some(active) || record.batch.agent_uri !== agent_uri || record.batch.reason !== reason) {
                throw new Error("Continue an open batch with its original agent session and reason.");
            }
            return record;
        }
        const id = newId();
        return { batch: { batch_id: id, batch_uri: `siyuan://plugins/ontology/pending?batch=${id}`, agent_uri, reason, items: [] }, guards: {} };
    }

    async function original(record: BatchRecord, op: Operation) {
        if (!("id" in op)) return {};
        const attrs = await notes.attrs(op.id);
        const id = attrs[BATCH_ID];
        const structural = op.action === "move_document" || op.action === "delete_document";
        if (attrs[BEFORE_AGENT] && (!id || structural)) throw new Error("Resolve the pending content on this target first.");
        if (!id) {
            if (structural) return {};
            return { before: { markdown: await native.markdown(op.id), agentUri: attrs[AGENT_URI] ?? "" } };
        }
        const previous = id === record.batch.batch_id ? record : await read(id);
        const item = previous.batch.items.find(item => active(item) && item.target.id === op.id);
        if (!item) throw new Error("Stale batch link: no matching Pending item.");
        return { prior: { previous, item }, before: previous.guards[item.item_id].before };
    }

    async function propose(op: Operation, agent_uri: string, warn: (warnings: Warnings) => void) {
        const targets: Target[] = [];
        if (op.action === "move_document" || op.action === "delete_document") {
            const { target, tree, destination } = await native.preview(op);
            targets.push(target);
            return { targets, ids: [op.id], tree, destination };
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
            const stage = staging[id];
            if (stage) targets.push({ id, action: stage === NEW_BLOCK ? "new_block" : stage === DELETE_BLOCK ? "delete_block" : "edit_block" });
        }
        return { targets, ids: result.deleted ?? result.tagged };
    }

    async function apply(record: BatchRecord, op: Operation, warn: (warnings: Warnings) => void): Promise<WriteBatchResult["results"][number]> {
        const { batch } = record;
        await notes.flush();
        const { prior, before } = await original(record, op);
        const change = await propose(op, batch.agent_uri, warn);
        const items: PendingItem[] = change.targets.map(target => ({ target, item_id: newId(), decision: { status: "pending" } }));
        const ids = items.map(item => item.target.id);
        for (const id of ids) await native.patch(id, { [BATCH_ID]: batch.batch_id });
        if (before && "id" in op && !ids.includes(op.id)) await native.patch(op.id, { [BATCH_ID]: "", [AGENT_URI]: before.agentUri });
        await notes.flush();
        if (items.length) {
            const versions = await native.versions(ids);
            for (const item of items) record.guards[item.item_id] = {
                revision: versions.get(item.target.id)!, tree: change.tree, destination: change.destination,
                before: "id" in op && op.id === item.target.id ? before : undefined,
            };
        }
        if (prior) {
            const { previous, item } = prior;
            const replacement = items.find(next => next.target.id === item.target.id);
            if (previous === record || !replacement) previous.batch.items.splice(previous.batch.items.indexOf(item), 1);
            else item.decision = { status: "superseded", superseded_by: { batch_id: batch.batch_id, item_id: replacement.item_id } };
            delete previous.guards[item.item_id];
        }
        batch.items.push(...items);
        if (items.length || prior?.previous === record) await save(record);
        if (prior && prior.previous !== record) await save(prior.previous);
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
            const remaining = new Set(record.batch.items.filter(active).map(item => item.item_id));
            for (const result of results) if (result.status !== "failed") result.item_ids = result.item_ids.filter(id => remaining.has(id));
            const { batch_id, batch_uri } = record.batch;
            return { batch_id, batch_uri, results };
        });
    }

    function listPendingBatches(): Promise<PendingBatch[]> {
        return serialize(async () => {
            if (!(await api.storage.list("")).some(entry => entry.name === DIRECTORY)) return [];
            const files = (await api.storage.list(DIRECTORY)).filter(file => file.name.endsWith(".json"));
            const batches: PendingBatch[] = [];
            for (const file of files.sort((a, b) => a.updated - b.updated)) {
                const { batch } = await read(file.name.slice(0, -5));
                if (batch.items.some(active)) batches.push(batch);
            }
            return batches;
        });
    }

    function decidePendingBatch(input: PendingDecision): Promise<PendingBatch> {
        return serialize(async () => {
            const { batch_id, item_ids, decision } = PendingDecision.parse(input);
            const record = await read(batch_id);
            const selected = record.batch.items.filter(item => active(item) && item_ids.includes(item.item_id));
            if (selected.length !== item_ids.length) throw new Error("Stale or duplicate selection. Reload Pending before deciding.");
            const accept = decision === "accept";
            for (const item of selected) {
                if (!active(item)) continue;
                try {
                    const covered = await native.decide(item, accept, record.batch, selected, record.guards);
                    for (const resolved of [item, ...covered]) {
                        resolved.decision = { status: accept ? "accepted" : "rejected" };
                        delete record.guards[resolved.item_id];
                    }
                } catch (error) {
                    item.decision = { status: "pending", error: message(error) };
                }
                await save(record);
            }
            await notes.flush();
            return record.batch;
        });
    }

    return { writeBatch, listPendingBatches, getPendingBatch: (id: string) => serialize(async () => (await read(id)).batch), decidePendingBatch };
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
