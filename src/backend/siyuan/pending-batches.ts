import type { ISiyuan } from "siyuan/kernel";
import { z } from "zod/v4";
import { PendingBatch, PendingDecision, PendingId, SiYuanProtocol, WriteBatch, type PendingItem, type WriteBatchResult } from "../../contracts/pending-batch";
import { inspectAgentDOM, softLint } from "../../backend_core/host_capa/text";
import { createKernelRequest } from "./api";
import { createAgentCanvas } from "./host_capa/canvas";
import { AGENT_URI, BEFORE_AGENT, createAgentNotes, NEW_BLOCK } from "./host_capa/notes";
import { BATCH_ID, CLEAR_REVIEW, createPendingTargets, PRIOR_URI, validBaseline } from "./pending-targets";

const DIRECTORY = "pending-batches";
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const active = (item: PendingItem) => item.decision.status === "pending";
const creation = (item: PendingItem) => active(item) && item.target.action === "new_document";
const notification = (item: PendingItem) => item.item_id.startsWith("tree-");
const pendingBlock = (item: PendingItem) => active(item) && !notification(item);
const needsTarget = (item: PendingItem) => pendingBlock(item) || creation(item);
const StoredBatch = PendingBatch.safeExtend({ labels: z.record(PendingId, z.string()).optional() });
type StoredBatch = z.infer<typeof StoredBatch>;
const publicBatch = ({ labels: _, ...batch }: StoredBatch) => batch;
const sameSource = (batch: PendingBatch, source: PendingBatch | WriteBatch) =>
    batch.agent_uri === source.agent_uri && batch.agent_ontology_doc_uri === source.agent_ontology_doc_uri;
type Operation = WriteBatch["operations"][number];
type Proposal = { target: PendingItem["target"]; attrs?: Record<string, string>; label?: string };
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

    async function read(id: string): Promise<StoredBatch> {
        const data = await api.storage.get(`${DIRECTORY}/${PendingId.parse(id)}.json`);
        const batch = StoredBatch.parse(await data.json());
        if (batch.batch_id !== id) throw new Error("Pending batch identity mismatch.");
        return batch;
    }

    function save(batch: StoredBatch) {
        const path = `${DIRECTORY}/${batch.batch_id}.json`;
        return batch.items.some(active) ? api.storage.put(path, JSON.stringify(batch)) : api.storage.remove(path);
    }

    async function review(batch: StoredBatch) {
        const baselines: Record<string, string> = {};
        const items: PendingItem[] = [];
        for (const item of batch.items) {
            const { id } = item.target;
            if (needsTarget(item) && await request<boolean>("/api/block/checkBlockExist", { id }) === false) continue;
            if (pendingBlock(item)) {
                const attrs = await notes.attrs(id);
                if (attrs[BATCH_ID] !== batch.batch_id) continue;
                const before = attrs[BEFORE_AGENT];
                if (!validBaseline(item.target, before)) {
                    await native.patch(id, CLEAR_REVIEW);
                    continue;
                }
                baselines[item.item_id] = before === NEW_BLOCK || before === "\u200b" ? "" : before;
            }
            items.push(item);
        }
        if (items.length !== batch.items.length) {
            batch.items = items;
            await save(batch);
        }
        return { batch: publicBatch(batch), baselines };
    }

    async function batches() {
        if (!(await api.storage.list("")).some(entry => entry.name === DIRECTORY)) return [];
        const files = (await api.storage.list(DIRECTORY)).filter(file => file.name.endsWith(".json"));
        return Promise.all(files.sort((a, b) => a.updated - b.updated).map(file => read(file.name.slice(0, -5))));
    }

    async function propose(op: Operation, agent_uri: string, pending: PendingItem[], warn: (warnings: Warnings) => void): Promise<Proposal[]> {
        if (op.action === "delete_document") {
            return [{ target: { ...op, descendant_ids: [] }, label: await native.removeTree(op.id, true) }];
        } else if (op.action === "move_document") {
            await canvas.document(op.id);
            await native.move(op.id, op.destination_id);
            return [{ target: { ...op, descendant_ids: [] } }];
        } else if (op.action === "create_node") {
            const created = await canvas.create(op);
            if (created.error) throw new Error(`Document ${created.id} was created. ${created.error} ${created.guidance}`);
            warn(created.warnings);
            return [{ target: { action: "new_document", id: created.id, descendant_ids: [] } }];
        }

        const anchor = "parentID" in op ? op.parentID : "previousID" in op ? op.previousID : op.id;
        const { rootID } = await request<{ rootID: string }>("/api/block/getBlockInfo", { id: anchor });
        const blocks = await notes.snapshot(rootID);
        const target = blocks.get(anchor);
        await native.checkOverlap(op, pending.filter(({ target: { id } }) => {
            const other = blocks.get(id);
            const headingSiblings = target && other && target.parent === other.parent
                && (target.kind === "NodeHeading" || other.kind === "NodeHeading");
            return id === anchor || !headingSiblings;
        }));
        if ("parentID" in op || "previousID" in op) {
            const placement = "parentID" in op ? { parentID: op.parentID } : { previousID: op.previousID };
            await request(`/api/block/${op.action}Block`, { ...placement, dataType: "markdown", data: op.markdown });
            await notes.flush();
            const added = [...(await notes.snapshot(rootID)).values()].filter(block => !blocks.has(block.id));
            if (!added.length) throw new Error("Native insertion not found.");
            warn(softLint(added, op.block_limit));
            const parents = new Set(added.map(block => block.parent));
            return added.filter(({ parent }) => !parent || blocks.has(parent) || parent === rootID).map(({ id }) => ({
                target: { id, action: "new_block" },
                attrs: parents.has(id) ? undefined : { [BEFORE_AGENT]: NEW_BLOCK, [AGENT_URI]: agent_uri },
            }));
        }
        const { id } = op;
        const attrs = await notes.attrs(id);
        if (!target || [...blocks.values()].some(block => block.parent === id)) {
            if (target && op.action === "delete") {
                return [{ target: { id, action: "delete_block" }, label: await native.removeTree(id, false) }];
            }
            throw new Error("Edit individual leaf blocks; document/container replacement would lose review baselines.");
        }
        const before = attrs[BEFORE_AGENT] || (await native.leaf(id)).markdown || "\u200b";
        const uri = (attrs[BATCH_ID] ? attrs[PRIOR_URI] : attrs[AGENT_URI]) ?? "";
        const result = await notes.write(op, agent_uri, attrs);
        warn(result.warnings);
        if (result.deleted) return [];
        if (op.action === "update" && ((await native.leaf(id)).markdown || "\u200b") === before) {
            await native.patch(id, { ...CLEAR_REVIEW, [AGENT_URI]: uri });
            return [];
        }
        const action = before === NEW_BLOCK ? "new_block" : op.action === "delete" || !op.markdown.trim() ? "delete_block" : "edit_block";
        return [{ target: { id, action }, attrs: { [BEFORE_AGENT]: before.replace(/\n/g, "_esc_newline_"), [PRIOR_URI]: uri } }];
    }

    async function apply(batch: StoredBatch, records: StoredBatch[], op: Operation, warn: (warnings: Warnings) => void): Promise<WriteBatchResult["results"][number]> {
        await notes.flush();
        const pending = records.flatMap(record => record.items.filter(pendingBlock));
        const cancellation = op.action === "delete_document" && records.some(record => sameSource(record, batch)
            && record.items.some(item => creation(item) && item.target.id === op.id));
        const removed = op.action === "delete_document" && await native.inDocumentTree(op.id,
            records.flatMap(record => record.items.filter(needsTarget)));
        const prior = (op.action === "update" || op.action === "delete") && pending.find(item => item.target.id === op.id);
        const previous = prior && records.find(record => record.items.includes(prior));
        const roots = await propose(op, batch.agent_uri, pending, warn);
        const items: PendingItem[] = [];
        for (const { target, attrs, label } of cancellation ? [] : roots) {
            let item_id = newId();
            if (!attrs) {
                item_id = "tree-" + item_id;
                if (label) (batch.labels ??= {})[item_id] = label;
            } else {
                await native.patch(target.id, { ...attrs, [BATCH_ID]: batch.batch_id });
                item_id += (await native.leaf(target.id)).version;
            }
            items.push({ target, item_id, decision: { status: "pending" } });
        }
        await notes.flush();
        const changed = new Set<StoredBatch>();
        if (items.length) changed.add(batch);
        if (removed && removed.size) {
            for (const record of records) {
                const kept = record.items.filter(item => !needsTarget(item) || !removed.has(item.target.id));
                if (kept.length === record.items.length) continue;
                record.items = kept;
                changed.add(record);
            }
        }
        if (prior && previous) {
            if (previous === batch || !items.length) previous.items.splice(previous.items.indexOf(prior), 1);
            else prior.decision = { status: "superseded", superseded_by: { batch_id: batch.batch_id, item_id: items[0].item_id } };
            changed.add(previous);
        }
        batch.items.push(...items);
        for (const record of changed) await save(record);
        const block_ids = "id" in op ? [op.id] : roots.map(root => root.target.id);
        return { status: "applied", block_ids, item_ids: items.map(item => item.item_id) };
    }

    function writeBatch(input: WriteBatch, onWarnings?: (index: number, warnings: Warnings) => void): Promise<WriteBatchResult> {
        return serialize(async () => {
            const parsed = WriteBatch.parse(input);
            for (const op of parsed.operations) if ("markdown" in op) {
                await notes.validateMarkdown(op.markdown);
                if (op.action !== "update" || !op.markdown.trim()) continue;
                const { html } = await request<{ html: string }>("/api/lute/md2html", { markdown: op.markdown });
                const dom = await request<string>("/api/lute/html2BlockDOM", { dom: html });
                if (inspectAgentDOM(dom).size !== 1) throw new Error("Update one leaf at a time; insert new subtrees separately.");
            }
            const { agent_uri, agent_ontology_doc_uri, reason } = parsed;
            const source = agent_ontology_doc_uri.slice(`${SiYuanProtocol.value}//blocks/`.length);
            if ((await notes.readBlocks([source]))?.[0]?.type !== "d") throw new Error("The source must be an existing SiYuan document.");
            const records = await batches();
            const id = parsed.batch_id ?? newId();
            let record = records.find(batch => batch.batch_id === id);
            if (!parsed.batch_id) {
                record = { batch_id: id, batch_uri: `${SiYuanProtocol.value}//plugins/ontology/pending?batch=${id}`, agent_uri, agent_ontology_doc_uri, reason, items: [] };
                records.push(record);
            }
            if (!record || !sameSource(record, parsed) || record.reason !== reason) throw new Error("Continue an open batch with its original agent session, source document and reason.");
            const results: WriteBatchResult["results"] = [];
            for (const [index, op] of parsed.operations.entries()) {
                try { results.push(await apply(record, records, op, warnings => onWarnings?.(index, warnings))); }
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
            const results = await Promise.all((await batches()).map(review));
            return results.map(result => result.batch).filter(batch => batch.items.some(active));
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
                if (!accept && notification(item)) continue;
                try {
                    if (!notification(item)) await native.decide(item, accept, batch_id);
                    item.decision = { status: accept ? "accepted" : "rejected" };
                } catch (error) {
                    item.decision = { status: "pending", error: message(error) };
                }
                await save(record);
            }
            await notes.flush();
            return publicBatch(record);
        });
    }

    return {
        writeBatch, listPendingBatches, decidePendingBatch,
        getPendingBatch: (id: string) => serialize(async () => (await review(await read(id))).batch),
        getPendingLabels: (id: string) => serialize(async () => (await read(id)).labels ?? {}),
        getPendingBaselines: (id: string) => serialize(async () => (await review(await read(id))).baselines),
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
