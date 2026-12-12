import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const url = source => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const sdk = url(`export const calls = [], tabs = [];
    export const state = { result: {code: 0, data: []} };
    export async function fetchSyncPost(route, data) { calls.push({route, data}); return state.reply ? state.reply(route, data) : state.result; }
    export const openTab = options => tabs.push(options);`);
const native = await import(sdk);
const hooks = registerHooks({ resolve(name, context, next) {
    if (name === "siyuan") return next(sdk, context);
    return next(name.startsWith(".") && !name.endsWith(".ts") ? name + ".ts" : name, context);
} });
const { collectPending, registerPendingDock } = await import("./pending.ts");
const { registerPendingCapabilities } = await import("./pending-capabilities.ts");
hooks.deregister();
const tools = {};
registerPendingCapabilities({ addAgentCapability({ name, handler }) { tools[name] = handler; } });
const row = { id: "20261210000000-abcdefg", content: "Agent edited text <safe>", document_title: "Review file", updated: "20261210010000" };
const label = `${row.document_title} · ${row.content}`;

test("review_pending returns only compact metadata at or below the requested path", async () => {
    native.calls.length = 0;
    const changes = [
        { id: "a", kind: "new", root_id: "a", hpath: "/Work" },
        { id: "b", kind: "edit", root_id: "doc", hpath: "/Work/Plan" },
    ];
    native.state.result = { code: 0, data: [...changes, { ...changes[0], id: "c", hpath: "/Workshop" }] };
    const review = await tools.review_pending({ hpath_prefix: "/Work" });
    assert.deepEqual(review.structuredContent, { total: 2, changes });
    assert.equal(native.calls.length, 1);
    assert.match(native.calls[0].data.stmt, /b.id, b.root_id, b.hpath/);
});

test("both batch decisions continue past a failed ID and report the remaining count", async t => {
    t.after(() => { delete native.state.reply; });
    native.state.reply = (route, { id }) => {
        if (route.endsWith("/sql")) return { code: 0, data: [{ remaining: 4 }] };
        if (route.endsWith("/getBlockAttrs")) return { code: 0, data: id === "gone" ? {} : { type: "doc", "custom-ontology-before-agent": "__NEW__" } };
        return { code: 0 };
    };
    for (const [tool, key, route] of [[tools.accept_pending, "accepted", "/api/attr/setBlockAttrs"], [tools.reject_pending, "rejected", "/api/filetree/removeDocByID"]]) {
        native.calls.length = 0;
        const result = await tool({ ids: ["a", "gone", "b"] });
        assert.deepEqual(result.structuredContent, { [key]: ["a", "b"], failed: [{ id: "gone", reason: "Block has no pre-agent text." }], remaining: 4 });
        assert.deepEqual(native.calls.filter(call => call.route === route).map(call => call.data.id), ["a", "b"]);
    }
});

test("one collector provides a Diff tag, stored update timestamp and only the decision target", async () => {
    native.calls.length = 0;
    native.state.result = { code: 0, data: [row, { ...row, id: "second", content: "" }] };
    const items = await collectPending();
    assert.deepEqual(native.calls.map(call => call.route), ["/api/query/sql"]);
    assert.match(native.calls[0].data.stmt, /ORDER BY b.updated ASC, b.id ASC LIMIT -1/);
    assert.deepEqual(items[0], { tag_title: "Diff", timestamp: row.updated, kind: "agent-edit", title: label, uri: `siyuan://blocks/${row.id}` });
    assert.deepEqual(items[1], { tag_title: "Diff", timestamp: row.updated, kind: "agent-edit", title: "Review file · second", uri: "siyuan://blocks/second" });
    native.state.result = { code: 0, data: null };
    assert.deepEqual(await collectPending(), []);
    native.state.result = { code: 1, msg: "Query failed" };
    await assert.rejects(collectPending(), /Query failed/);
    native.state.result = { code: 0, data: [row], limit: 64, truncated: true };
    await assert.rejects(collectPending(), /incomplete.*64 rows/);
});

test("100 collected items retain oldest-first server order with the latest at the bottom", async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ ...row, id: `block-${i}`, content: `Edit ${i}`, updated: `2026121001${String(Math.floor(i / 60)).padStart(2, "0")}${String(i % 60).padStart(2, "0")}` }));
    native.state.result = { code: 0, data: rows, limit: 0, truncated: false };
    const items = await collectPending();
    assert.deepEqual(items.map(item => item.uri), rows.map(row => `siyuan://blocks/${row.id}`));
    assert.equal(items.at(-1).timestamp, rows.at(-1).updated);
});

class Element {
    children = []; attrs = {}; style = {};
    constructor(ownerDocument) { this.ownerDocument = ownerDocument; }
    append(...children) { for (const child of children) this.insertBefore(child, null); }
    replaceChildren(...children) { for (const child of [...this.children]) child.remove(); this.append(...children); }
    remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
    insertBefore(child, next) { child.remove(); child.parent = this; this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child); }
    setAttribute(key, value) { this.attrs[key] = value; }
    querySelector() { return this.button ??= new Element(this.ownerDocument); }
}

function setup(t) {
    const oldTimeout = globalThis.setTimeout, oldClear = globalThis.clearTimeout;
    const timers = new Map(); let timer = 0;
    globalThis.setTimeout = (callback, ms) => { assert.equal(ms, 200); timers.set(++timer, callback); return timer; };
    globalThis.clearTimeout = id => timers.delete(id);
    t.after(() => { globalThis.setTimeout = oldTimeout; globalThis.clearTimeout = oldClear; });
    native.calls.length = 0;
    native.state.result = { code: 0, data: [] };
    native.tabs.length = 0;
    const doc = { createElement: () => new Element(doc) }, element = new Element(doc);
    const events = new Map();
    const eventBus = { on: (name, fn) => events.set(name, fn), off(name, fn) { assert.equal(events.get(name), fn); events.delete(name); } };
    let options;
    const app = {};
    const dispose = registerPendingDock({ app, eventBus, addDock(value) { options = value; } });
    t.after(dispose);
    const model = { element };
    options.init.call(model);
    const flush = async () => { await new Promise(resolve => setImmediate(resolve)); };
    const debounce = async () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(fn => fn()); await flush(); };
    const emit = (name, detail = {}) => events.get(name)?.({ detail });
    const wrapper = element.children[0], list = wrapper.children[0], refresh = wrapper.button;
    return { options, app, model, element, wrapper, list, refresh, timers, events, emit, flush, debounce, dispose };
}

test("native events coalesce one refresh, preserve navigation, and drive 100 to 99 to empty", async t => {
    const s = setup(t), { list, refresh, timers, events, emit, flush, debounce } = s;
    await flush();
    assert.equal(s.options.type, "ontology_pending");
    assert.equal(s.options.config.title, "Pending");
    assert.equal(events.size, 2);
    assert.equal(native.calls.length, 1);
    assert.equal(timers.size, 0);
    assert.equal(s.wrapper.style.height, "100%");
    assert.equal(list.className, "b3-list fn__flex-1");
    assert.equal(list.children[0].textContent, "No pending decisions");
    native.state.result = { code: 0, data: [row] };
    await refresh.onclick();
    const pending = list.children[0], [header, title] = pending.children;
    const [tag, space, timestamp] = header.children;
    assert.equal(pending.className, "b3-list-item b3-list-item--two ontology-pending-item");
    assert.equal(header.className, "b3-list-item__first b3-button b3-button--text");
    assert.equal(header.style.width, "100%");
    assert.equal(header.style.justifyContent, "flex-start");
    assert.equal(space.className, "fn__space");
    assert.equal(tag.className, "b3-chip b3-chip--small");
    assert.equal(tag.textContent, "Diff");
    assert.equal(timestamp.textContent, "2026-12-10 01:00:00");
    assert.equal(timestamp.dateTime, "2026-12-10T01:00:00");
    assert.equal(header.type, "button");
    assert.equal(header.attrs["aria-label"], "Go to decide");
    assert.equal(header.attrs["data-uri"], `siyuan://blocks/${row.id}`);
    assert.equal(title.textContent, label);
    assert.equal(pending.children.length, 2);
    assert.equal(header.children.length, 3);
    header.onclick();
    assert.deepEqual(native.tabs, [{ app: s.app, doc: { id: row.id, action: ["cb-get-hl", "cb-get-focus"] } }]);
    emit("ws-main", { cmd: "unrelated" }); assert.equal(timers.size, 0);
    emit("sync-end"); await debounce();
    assert.equal(list.children[0], pending, "unchanged results preserve keyboard focus");
    const rows = Array.from({ length: 100 }, (_, i) => ({ ...row, id: `block-${i}` }));
    native.state.result = { code: 0, data: rows, limit: 0, truncated: false };
    const before = native.calls.length;
    emit("ws-main", { cmd: "transactions" }); emit("ws-main", { cmd: "databaseIndexCommit" }); emit("sync-end");
    assert.equal(timers.size, 1); assert.equal(native.calls.length, before);
    await debounce(); assert.equal(native.calls.length, before + 1);
    assert.equal(list.children.length, 100);
    native.state.result = { code: 0, data: rows.slice(0, 50).concat(rows.slice(51)), limit: 0, truncated: false };
    emit("ws-main", { cmd: "databaseIndexCommit" }); await debounce();
    assert.equal(list.children.length, 99);
    assert(!list.children.some(row => row.children[0].title === "siyuan://blocks/block-50"));
    native.state.result = { code: 0, data: [] };
    emit("ws-main", { cmd: "transactions" }); await debounce();
    assert.equal(list.children[0].textContent, "No pending decisions");
    native.state.result = { code: 1, msg: "Offline" };
    await refresh.onclick(); assert.match(list.children[0].textContent, /Offline/);
    native.state.result = { code: 0, data: [] };
    s.options.init.call(s.model); await flush(); assert.equal(s.element.children.length, 1); assert.equal(events.size, 2);
    const staleEvent = events.get("ws-main");
    emit("sync-end"); assert.equal(timers.size, 1);
    s.dispose(); s.dispose();
    assert.equal(s.element.children.length, 0); assert.equal(timers.size, 0); assert.equal(events.size, 0);
    header.onclick();
    staleEvent({ detail: { cmd: "transactions" } }); assert.equal(timers.size, 0);
    s.options.init.call(s.model); s.options.destroy.call(s.model);
    assert.equal(native.tabs.length, 1); assert.equal(s.element.children.length, 0);
});

test("events during a request queue one newer read; stale results and unloaded requests never render", async t => {
    const s = setup(t); await s.flush();
    let finishOld, finishNew;
    native.state.result = new Promise(resolve => { finishOld = resolve; });
    s.emit("ws-main", { cmd: "transactions" }); await s.debounce();
    native.state.result = new Promise(resolve => { finishNew = resolve; });
    s.emit("ws-main", { cmd: "databaseIndexCommit" }); await s.debounce();
    assert.equal(native.calls.length, 2, "one read in flight");
    finishOld({ code: 0, data: [{ ...row, content: "stale" }] }); await s.flush();
    assert.equal(native.calls.length, 3);
    assert.equal(s.list.children[0].textContent, "No pending decisions");
    finishNew({ code: 0, data: [row] }); await s.flush();
    assert.equal(s.list.children[0].children[1].textContent, label);
    let finish;
    native.state.result = new Promise(resolve => { finish = resolve; });
    const pending = s.refresh.onclick(); s.dispose();
    finish({ code: 0, data: [row] }); await pending; await s.flush();
    assert.equal(s.element.children.length, 0); assert.equal(s.events.size, 0); assert.equal(s.timers.size, 0);
});


test("repeated edits upsert the same block row, never a title or intermediate entry", async t => {
    const s = setup(t); await s.flush();
    native.state.result = { code: 0, data: [row, { ...row, id: "other" }] };
    await s.refresh.onclick();
    const [original, other] = s.list.children, header = original.children[0];
    const second = { ...row, content: "V2 with latest human edits", updated: "20261211010000" };
    native.state.result = { code: 0, data: [{ ...row, id: "other" }, second] };
    await s.refresh.onclick();
    assert.deepEqual(s.list.children, [other, original]);
    assert.equal(original.children[0], header);
    assert.equal(original.children[1].textContent, `${row.document_title} · ${second.content}`);
    assert.equal(header.children[2].textContent, "2026-12-11 01:00:00");
    native.state.result = { code: 0, data: [{ ...row, id: "other" }] };
    await s.refresh.onclick();
    assert.deepEqual(s.list.children, [other]);
    native.state.result = { code: 0, data: [row] };
    await s.refresh.onclick();
    assert.equal(s.list.children.length, 1);
    assert.notEqual(s.list.children[0], original, "a cleared review cycle creates a fresh row");
});


test("empty deletion entries show the original prefix instead of a block ID", async () => {
    native.state.result = { code: 0, data: [{ ...row, type: "p", markdown: "", content: "", before_agent: "The original several words should identify this deletion clearly" }] };
    const [item] = await collectPending();
    assert.equal(item.title, 'Review file · “The original several words should identify…” is deleted');
    assert.equal(item.uri, `siyuan://blocks/${row.id}`);
});
