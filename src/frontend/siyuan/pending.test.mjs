import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const sdk = `data:text/javascript;base64,${Buffer.from(`
    export const state = { rows: [] };
    export const fetchSyncPost = async (route, body) => {
        if (route === "/api/attr/batchGetBlockAttrs") {
            state.sourceIds = body.ids;
            return { code: 0, data: state.docs };
        }
        if (route !== "/api/query/sql") throw Error(route);
        state.query = body.stmt;
        return { code: 0, data: state.rows };
    };
    export const getFrontend = () => state.frontend ?? "browser-mobile", getAllModels = undefined;
    export const showMessage = () => {}, openMobileFileById = () => {}, openTab = () => {};
`).toString("base64")}`;
const { state } = await import(sdk);
const hooks = registerHooks({
    resolve(name, context, next) {
        if (name === "siyuan") return next(sdk, context);
        if (name === "./document-icon") return next(name + ".tsx", context);
        return next(name.startsWith(".") && !/\.\w+$/.test(name) ? name + ".ts" : name, context);
    },
    load(url, context, next) {
        if (!url.endsWith(".tsx")) return next(url, context);
        const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
        });
        return { shortCircuit: true, format: "module", source: outputText };
    },
});
const { BatchCard, Preview, DecisionButtons } = await import("./pending.tsx");
const { registerAgentBlocks } = await import("./agent-blocks.ts");
const { canReject, filterPendingCards, listActive, listPendingCards, reviewChanges, decide, inlineItems, decideVisible } = await import("./pending-review.ts");
const { registerPendingCapabilities } = await import("./pending-capabilities.ts");
const { SiYuanProtocol } = await import("../../contracts/pending-batch.ts");
hooks.deregister();

const [a, b, c, root, child, dest] = [..."abcdef"].map(ch => "20261213000000-" + ch.repeat(7));
const edit = { item_id: "edit", target: { id: a, action: "edit_block" }, decision: { status: "pending" } };
const add = { item_id: "add", target: { id: b, action: "new_block" }, decision: { status: "pending" } };
const drop = { item_id: "drop", target: { id: c, action: "delete_block" }, decision: { status: "pending" } };
const move = { item_id: "tree-move", target: { id: root, action: "move_document", descendant_ids: [], destination_id: dest }, decision: { status: "pending" } };
const notice = { item_id: "tree-created", target: { id: child, action: "new_document", descendant_ids: [] }, decision: { status: "pending" } };
const removed = { item_id: "tree-removed", target: { id: dest, action: "delete_document", descendant_ids: [] }, decision: { status: "pending" } };
const subtree = { ...add, item_id: "tree-subtree" };
const removedTree = { ...drop, item_id: "tree-drop" };
const batch = { batch_id: "batch", batch_uri: SiYuanProtocol.value + "//plugins/ontology/pending?batch=batch", reason: "Plan", agent_uri: "https://example.org/test", items: [edit, add, drop, move] };
const render = change => renderToStaticMarkup(createElement(Preview, { change }));

test("mobile agent blocks still open Pending from the block menu without desktop models", () => {
    const listeners = new Map(), opened = [];
    const eventBus = { on: (name, fn) => listeners.set(name, fn), off: name => listeners.delete(name) };
    const blocks = registerAgentBlocks({ eventBus }, () => false, { inline: new Map([[a, { batch: batch.batch_id }]]), open: (...args) => opened.push(args) });
    const block = { dataset: { nodeId: a }, getAttribute: key => key === "custom-ontology-batch-id" ? batch.batch_id : null };
    listeners.get("click-blockicon")({ detail: { blockElements: [block], menu: { addItem: item => item.click() } } });
    assert.deepEqual(opened, [[batch.batch_id, a]]);
    blocks.dispose();
    assert.equal(listeners.size, 0);
});

test("one active batch contains only current members, with superseded edits on their new owner", async () => {
    const superseded = { ...edit, decision: { status: "superseded" } };
    const next = { ...batch, batch_id: "next", items: [{ ...edit, item_id: "next-edit" }] };
    const call = { listPendingBatches: async () => [
        { ...batch, items: [superseded, { ...drop, decision: { status: "rejected" } }, add] },
        { ...batch, batch_id: "gone", items: [superseded] }, next,
    ] };
    assert.deepEqual(await listActive({ kernel: { rpc: { call } } }), [{ ...batch, items: [add] }, next]);
});

test("collapsed cards show local creation time and active folders without loading diffs", async () => {
    const created = new Date("2026-12-16T01:23:45Z");
    const batch_id = created.getTime().toString(36) + "-abc";
    const items = [edit, add, { ...drop, decision: { status: "accepted" } }];
    const call = { listPendingBatches: async () => [{ ...batch, batch_id, items }] };
    state.rows = [{ id: a, hpath: "/topology/sandbox/One" }, { id: b, hpath: "/topology/sandbox/Two" }];
    const [card] = await listPendingCards({ kernel: { rpc: { call } } });
    assert(!state.query.includes(c));
    assert.doesNotMatch(state.query, /markdown|attributes/i);
    assert.equal(card.summary, "2 in sandbox, topology");
    const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(created);
    for (const frontend of ["browser-desktop", "browser-mobile"]) {
        state.frontend = frontend;
        const html = renderToStaticMarkup(createElement(BatchCard, { batch: card }));
        assert.match(html, /aria-expanded="false".*<small><span[^>]*>2 in sandbox, topology<\/span><time /);
        assert(html.includes(`<time dateTime="${created.toISOString()}">${created.toLocaleDateString()} ${time}</time></small>`));
    }
});

test("source buttons use live document attributes, never the session URL or a saved icon", async t => {
    const previous = globalThis.window;
    globalThis.window = { siyuan: {} };
    t.after(() => { if (previous) globalThis.window = previous; else delete globalThis.window; });
    const sourced = { ...batch, batch_id: "sourced", agent_ontology_doc_uri: SiYuanProtocol.value + "//blocks/" + child };
    const call = { listPendingBatches: async () => [batch, sourced] };
    const cards = async () => (await listPendingCards({ kernel: { rpc: { call } } }))
        .map(batch => renderToStaticMarkup(createElement(BatchCard, { batch })));
    state.docs = { [child]: { type: "doc", title: "Source", icon: "1f680" } };
    const [legacy, current] = await cards();
    assert.deepEqual(state.sourceIds, [child]);
    assert.match(legacy, /lucide-link/);
    assert(legacy.includes(`title="${batch.agent_uri}"`));
    assert(current.includes(`title="Source\n${batch.agent_uri}"`));
    assert.match(current, /🚀/);
    for (const card of [legacy, current]) {
        assert.equal(card.split("ontology-pending-source").length, 2);
        assert(!card.includes(`>${batch.agent_uri}<`));
    }
    state.docs[child] = { type: "doc", title: "Renamed", icon: "uploaded/source.png" };
    const updated = (await cards())[1];
    assert(updated.includes(`title="Renamed\n${batch.agent_uri}"`));
    assert(updated.includes('src="/emojis/uploaded/source.png"'));
    state.docs[child] = null;
    assert.match((await cards())[1], /lucide-link/);
});

test("cards combine saved and live paths deepest first and distinguish root documents from unknown paths", async () => {
    const call = {
        listPendingBatches: async () => [
            { ...batch, items: [edit, removed] },
            { ...batch, batch_id: "root", items: [add] },
            { ...batch, batch_id: "unknown", items: [move] },
        ],
        getPendingLabels: async id => {
            assert.equal(id, batch.batch_id);
            return { [removed.item_id]: "/topology/sandbox/nested/Deleted" };
        },
    };
    state.rows = [{ id: a, hpath: "/topology/Live" }, { id: b, hpath: "/Root" }];
    const cards = await listPendingCards({ kernel: { rpc: { call } } });
    assert.deepEqual(cards.map(card => card.summary), ["2 in nested, sandbox, topology", "1 in /", "1"]);
    assert.deepEqual(cards.flatMap(card => card.items.map(item => item.folder)), ["/topology", "/topology/sandbox", "/", ""]);
});

test("a Pending folder narrows mixed batches to one project, including its subfolders", async () => {
    const call = { listPendingBatches: async () => [batch] };
    state.rows = [{ id: a, hpath: "/work/A/nested/One" }, { id: b, hpath: "/work/AB/Two" }, { id: c, hpath: "/other/A/Three" }];
    const cards = await listPendingCards({ kernel: { rpc: { call } } });
    const [card] = filterPendingCards(cards, "/work/A");
    assert.equal(card.summary, "1 in /work/A");
    assert.deepEqual(card.items.map(item => item.item_id), ["edit"]);
    assert.equal(filterPendingCards(cards, "")[0].items.length, 4);
});

test("mixed depths list repeated folders once at their deepest level and root last", async () => {
    const call = { listPendingBatches: async () => [batch] };
    state.rows = [
        { id: a, hpath: "/Root" },
        { id: b, hpath: "/shared/One" },
        { id: c, hpath: "/topology/sandbox/shared/field/Two" },
        { id: root, hpath: "/topology/sandbox/shared/field/Three" },
    ];
    const [card] = await listPendingCards({ kernel: { rpc: { call } } });
    assert.equal(card.summary, "4 in field, shared, sandbox, topology, /");
});

test("expanded members have isolated Markdown diffs and one structural preview, not a diff per descendant", async () => {
    state.rows = [[a, "## New heading"], [b, "<safe>"], [c, ""], [root, ""], [child, ""], [dest, ""]]
        .map(([id, markdown]) => ({ id, markdown, hpath: "/" + id, owner: batch.batch_id }));
    const plugin = { kernel: { rpc: { call: { async getPendingBaselines(id) {
        assert.equal(id, batch.batch_id);
        return { edit: "## Old heading", drop: "Gone" };
    } } } } };
    const changes = await reviewChanges(plugin, batch);
    assert.equal(changes.length, 4);
    const [edited, created, deleted, tree] = changes.map(render);
    assert.match(edited, /## <del>Old<\/del> heading/);
    assert.match(edited, /## <ins>New<\/ins> heading/);
    assert.doesNotMatch(edited, /Gone|safe/);
    assert.match(created, /<ins>&lt;safe&gt;<\/ins>/);
    assert.doesNotMatch(created, /Before/);
    assert.equal(changes[2].after, "");
    assert.deepEqual(changes[2].diff, { removed: [[0, 4]], added: [] });
    assert.match(deleted, /aria-label="Before"><del>Gone<\/del>.*aria-label="After"><ins>“Gone” is deleted<\/ins>/);
    assert.match(tree, /Moved · /);
    assert(tree.includes(root));
    assert(!tree.includes(child) && !state.query.includes(child));
    assert.doesNotMatch(tree, /<details>|<summary>/);
    state.rows[0].owner = "other";
    state.rows[1].markdown = "";
    state.rows[2].markdown = "Replacement";
    const [stale, empty, replaced] = (await reviewChanges(plugin, batch)).map(render);
    assert.match(stale, /Target replaced/);
    assert.match(empty, /Empty block/);
    assert.match(replaced, /aria-label="After"><ins>Replacement<\/ins><\/span>/);
});

test("built-in decisions stay scoped to reviewed item IDs, preserve failures and reject stale selections", async () => {
    const tools = {}, requests = [];
    const failure = { ...add, decision: { status: "pending", error: "conflict" } };
    const call = {
        getPendingBatch: async id => { assert.equal(id, "batch"); return batch; },
        decidePendingBatch: async input => {
            requests.push(input);
            return { ...batch, items: [{ ...edit, decision: { status: "accepted" } }, failure] };
        },
    };
    const plugin = { kernel: { rpc: { call } }, addAgentCapability({ name, handler }) { tools[name] = handler; } };
    registerPendingCapabilities(plugin, () => {});
    assert.deepEqual(Object.keys(tools), ["review_pending", "accept_pending", "reject_pending"]);
    assert.match((await tools.accept_pending({ ids: [a] })).error, /batch/);
    assert.match((await tools.reject_pending({ batch_id: "batch", item_ids: ["old"] })).error, /changed/);
    assert.match((await tools.reject_pending({ batch_id: "batch", item_ids: ["edit", "edit"] })).error, /changed/);
    assert.equal(requests.length, 0);
    const selection = { batch_id: "batch", item_ids: ["edit", "add"] };
    const result = await tools.accept_pending(selection);
    assert.deepEqual(requests, [{ ...selection, decision: "accept" }]);
    assert.deepEqual(result.structuredContent.remaining, [failure]);
});

test("only live roots open; deletion and missing targets do not navigate or report errors", async () => {
    const items = [move, notice, subtree, removed, removedTree];
    state.rows = items.slice(0, 3).map(({ target }) => ({ id: target.id, hpath: "/Now/" + target.id }));
    const plugin = { kernel: { rpc: { call: {
        getPendingLabels: async id => {
            assert.equal(id, batch.batch_id);
            return { [removed.item_id]: "/Old folder", [removedTree.item_id]: "/Other document" };
        },
        getPendingBaselines: async () => ({}),
    } } } };
    const changes = await reviewChanges(plugin, { ...batch, items });
    for (const change of changes.slice(0, 3)) {
        assert.match(render(change), /Now/);
        assert.doesNotMatch(render(change), /disabled|role="alert"|<details>|aria-label="Before"/);
    }
    assert.match(render(changes[3]), /Deleted · \/Old folder.*disabled/);
    assert.match(render(changes[4]), /Deleted subtree · \/Other document.*disabled/);
    state.rows = [];
    for (const change of await reviewChanges(plugin, { ...batch, items: [...items, edit, drop] })) {
        assert.match(render(change), /disabled/);
        assert.doesNotMatch(render(change), /role="alert"/);
    }
});

test("only leaf edits offer Reject; live notifications keep Confirm, including when missing", () => {
    const buttons = (items, all) => renderToStaticMarkup(createElement(DecisionButtons, { all, rejectable: items.some(canReject) }));
    for (const item of [edit, add, drop]) {
        assert.match(buttons([item], false), /aria-label="Accept".*aria-label="Reject"/);
    }
    const notices = [move, notice, removed, subtree, removedTree];
    assert.match(buttons([edit, ...notices], true), /aria-label="Accept all".*aria-label="Reject all"/);
    assert.match(buttons(notices, true), /aria-label="Accept all"/);
    assert.doesNotMatch(buttons(notices, true), /Reject/);
    for (const item of notices) {
        assert.match(buttons([item], false), /aria-label="Confirm"/);
        assert.doesNotMatch(buttons([item], false), /Reject|disabled/);
    }
});

test("Reject all leaves live notifications pending and Accept all includes them", async () => {
    const requests = [];
    const notices = [move, notice, removed, subtree, removedTree];
    const mixed = { ...batch, items: [edit, ...notices] };
    const call = { getPendingBatch: async () => mixed, decidePendingBatch: async input => { requests.push(input); return mixed; } };
    const plugin = { kernel: { rpc: { call } } };
    const apply = (decision, item_ids) => decide(plugin, { batch_id: "batch", item_ids, decision });
    const ids = mixed.items.map(item => item.item_id);
    await apply("accept", [removed.item_id]);
    await apply("reject", ids);
    await apply("accept", ids);
    for (const item of notices) {
        await assert.rejects(apply("reject", [item.item_id]), /Accept to dismiss/);
        assert(!inlineItems([mixed]).has(item.target.id));
    }
    assert.deepEqual(requests.map(row => row.item_ids), [[removed.item_id], ["edit"], ids]);
});

test("inline controls resolve the live edit when another edit replaces it in the same batch", async () => {
    const requests = [];
    const current = { ...batch, items: [{ ...edit, item_id: "replacement" }, add] };
    const plugin = { kernel: { rpc: { call: {
        listPendingBatches: async () => [current],
        getPendingBatch: async () => current,
        decidePendingBatch: async request => { requests.push(request); return current; },
    } } } };
    const shown = inlineItems([batch]).get(a);
    await assert.rejects(decide(plugin, { batch_id: shown.batch, item_ids: [shown.item.item_id], decision: "accept" }), /Selection changed/);
    await decideVisible(plugin, shown.item.target.id, "reject");
    assert.deepEqual(requests, [{ batch_id: "batch", item_ids: ["replacement"], decision: "reject" }]);
});
