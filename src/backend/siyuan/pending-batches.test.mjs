import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const hooks = registerHooks({ resolve(name, context, next) {
    return next(name.startsWith(".") && !/\.\w+$/.test(name) ? name + ".ts" : name, context);
} });
const { createPluginBackend } = await import("./backend.ts");
const { pendingBatches } = await import("./pending-batches.ts");
const { PendingBatch, WriteBatchResult } = await import("../../contracts/pending-batch.ts");
hooks.deregister();

const [BOX, DOC, CHILD, DEST, FIRST, SECOND, CREATED, EXTRA] = [..."abcdefgh"].map(c => "20261213000000-" + c.repeat(7));
const BATCH = "custom-ontology-batch-id", BEFORE = "custom-ontology-before-agent", URI = "custom-agent-uri";
const PRIOR = "custom-ontology-before-agent-uri";
const agent_uri = "https://example.org/session/review", reason = "Archive experiments";
const agent_ontology_doc_uri = "siyuan://blocks/" + DEST;
const move = { action: "move_document", id: DOC, destination_id: DEST };
const remove = { action: "delete_document", id: DOC };
const edit = (id, markdown) => ({ action: "update", id, markdown });

function fixture(t) {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    db.prepare("CREATE TABLE blocks(id TEXT PRIMARY KEY, root_id, parent_id, box, path, hpath, type, content, markdown, hash)").run();
    db.prepare("CREATE TABLE attributes(block_id, name, value, PRIMARY KEY(block_id,name))").run();
    const row = id => db.prepare("SELECT * FROM blocks WHERE id=?").get(id);
    const attrs = id => Object.fromEntries(db.prepare("SELECT name,value FROM attributes WHERE block_id=?").all(id).map(a => [a.name, a.value]));
    function add(id, root, path, content) {
        db.prepare("INSERT INTO blocks VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,root,root === id ? "" : root,BOX,path,"/"+content,root === id ? "d" : "p",content,content,1);
    }
    const document = (id, parent, title) => add(id, id, (parent ? row(parent).path.slice(0,-3) : "") + "/" + id + ".sy", title);
    const paragraph = (id, parent, text) => add(id, parent, row(parent).path, text);
    document(DOC, null, "Notes");
    document(CHILD, DOC, "Child");
    document(DEST, null, "Archive");
    paragraph(FIRST, DOC, "Original");
    paragraph(SECOND, CHILD, "Child text");
    const files = new Map(), calls = [];
    let updated = 0;
    const storage = {
        async put(key, value) { files.set(key, { value, updated: ++updated }); },
        async remove(key) { assert(files.delete(key)); },
        async get(key) {
            if (!files.has(key)) throw Error("missing file");
            return { json: async () => JSON.parse(files.get(key).value) };
        },
        async list(dir) {
            const entries = new Map(), prefix = dir ? dir + "/" : "";
            for (const [key, file] of files) if (key.startsWith(prefix)) {
                const [name, child] = key.slice(prefix.length).split("/");
                entries.set(name, { name, isDir: !!child, updated: file.updated });
            }
            return [...entries.values()];
        },
    };
    function request(route, body) {
        calls.push({ route, body });
        const { id } = body;
        switch (route) {
            case "flushTransaction": return null;
            case "sql": return db.prepare(body.stmt).all().map(row =>
                storage.reverseKeys ? Object.fromEntries(Object.entries(row).reverse()) : row);
            case "md2html": return { html: body.markdown };
            case "html2BlockDOM": return `<div data-node-id="temp"><div contenteditable="true">${body.dom}</div></div>`;
            case "checkBlockExist": return !!row(id);
            case "getBlockInfo": return { rootID: row(id).root_id };
            case "getBlockDOM": return { dom: db.prepare("SELECT * FROM blocks WHERE type!='d' AND (root_id=? OR id=?)").all(id,id)
                .map(b => `<div data-node-id="${b.id}" data-type="${b.type === "h" ? "NodeHeading" : "NodeParagraph"}"><div contenteditable="true">${b.content}</div></div>`).join("") };
            case "getBlockAttrs": return attrs(id);
            case "setBlockAttrs":
                if (id === CREATED && body.attrs["custom-canvas"] && storage.failGeometry) throw Error("geometry failed");
                for (const [key, value] of Object.entries(body.attrs)) db.prepare("INSERT OR REPLACE INTO attributes VALUES(?,?,?)").run(id,key,value.replaceAll("_esc_newline_", "\n"));
                db.prepare("UPDATE blocks SET hash=hash+1 WHERE id=?").run(id);
                return null;
            case "appendBlock":
                paragraph(EXTRA, body.parentID, body.data);
                return null;
            case "updateBlock": {
                assert.equal(body.dataType, "markdown");
                const heading = body.data.startsWith("## ");
                db.prepare("UPDATE blocks SET type=?,content=?,markdown=?,hash=hash+1 WHERE id=?")
                    .run(heading ? "h" : "p", heading ? body.data.slice(3) : body.data, body.data, id);
                db.prepare("DELETE FROM attributes WHERE block_id=?").run(id);
                return null;
            }
            case "createDocWithMd":
                document(CREATED, null, body.path.slice(1));
                paragraph(EXTRA, CREATED, body.markdown);
                return CREATED;
            case "removeDocByID": return db.prepare("DELETE FROM blocks WHERE root_id=?").run(id);
            case "deleteBlock": return db.prepare("DELETE FROM blocks WHERE id=?").run(id);
            case "moveDocsByID": return null;
            default: throw Error(route);
        }
    }
    const client = { async fetch(path, options) {
        return Response.json({ code: 0, data: request(path.split("/").pop(), JSON.parse(options.body)) });
    } };
    function load() {
        const api = { client, storage };
        const rpc = createPluginBackend(api);
        assert(!("writeBatch" in rpc));
        return {
            ...rpc,
            async write(operations, batch_id, overrides) {
                const result = await pendingBatches(api).writeBatch({ agent_uri, agent_ontology_doc_uri, reason, operations, batch_id, ...overrides });
                return WriteBatchResult.parse(result);
            },
            async decide(result, decision, item_ids = result.results.flatMap(r => r.item_ids)) {
                return PendingBatch.parse(await rpc.decidePendingBatch({ batch_id: result.batch_id, decision, item_ids }));
            },
        };
    }
    const changes = () => calls.filter(c => ["removeDocByID","moveDocsByID","deleteBlock"].includes(c.route));
    return { ...load(), load, db, files, storage, client, calls, row, document, request, attrs, changes };
}

test("a missing or non-document source stops the batch before deletion", async t => {
    const f = fixture(t);
    for (const id of [EXTRA, FIRST]) {
        await assert.rejects(f.write([remove], undefined, { agent_ontology_doc_uri: "siyuan://blocks/" + id }), /existing SiYuan document/);
    }
    assert.deepEqual(f.changes(), []);
    assert.equal(f.files.size, 0);
});

test("legacy batches without a source document remain reviewable after reload", async t => {
    const f = fixture(t);
    const result = await f.write([edit(FIRST, "Proposed")]);
    const path = "pending-batches/" + result.batch_id + ".json";
    const record = await (await f.storage.get(path)).json();
    delete record.agent_ontology_doc_uri;
    await f.storage.put(path, JSON.stringify(record));
    assert.deepEqual(await f.load().listPendingBatches(), [record]);
    await f.load().decide(result, "reject");
    assert.equal(f.row(FIRST).markdown, "Original");
});

test("one stored record, guarded preflight, scoped partial decisions survive reload", async t => {
    const f = fixture(t);
    await assert.rejects(f.write([move, edit(FIRST, '{: custom-foo="invalid"}')]), /IAL/);
    await assert.rejects(f.write([move], undefined, { reason: "two\nlines" }));
    assert.equal(f.files.size, 0);
    assert(!f.attrs(DOC)[BATCH]);
    const r = await f.write([edit(FIRST, "Modified"), { action: "delete", id: SECOND }]);
    assert.equal(f.files.size, 1);
    assert.equal(f.attrs(FIRST)[BATCH], r.batch_id);
    assert.equal(f.attrs(SECOND)[BEFORE], "Child text");
    const partial = await f.decide(r, "accept", r.results[0].item_ids);
    assert.deepEqual(partial.items.map(i => i.decision.status), ["accepted", "pending"]);
    assert.equal(partial.reason, reason);
    assert.equal(partial.agent_uri, agent_uri);
    assert.equal(partial.agent_ontology_doc_uri, agent_ontology_doc_uri);
    assert(!f.attrs(FIRST)[BATCH] && !f.attrs(FIRST)[BEFORE]);
    assert.deepEqual(await f.load().listPendingBatches(), [partial]);
    await assert.rejects(f.load().decide(r, "accept"), /Stale/);
    assert.deepEqual(f.changes(), []);
    await f.load().decide(r, "reject", r.results[1].item_ids);
    assert.equal(f.row(SECOND).content, "Child text");
    assert.deepEqual(await f.listPendingBatches(), []);
    await assert.rejects(f.write([move], r.batch_id), /open batch/);
});

test("repeat writes with and without a batch ID supersede the previous owner and restore the first baseline", async t => {
    const f = fixture(t);
    f.request("setBlockAttrs", { id: FIRST, attrs: { [BEFORE]: "Before", [URI]: agent_uri } });
    const initial = await f.write([edit(FIRST, "One")]);
    assert.equal(f.attrs(FIRST)[BATCH], initial.batch_id);
    await assert.rejects(f.write([edit(FIRST, "Other session")], initial.batch_id, { agent_uri: agent_uri + "#other" }), /session/);
    await assert.rejects(f.write([edit(FIRST, "Other source")], initial.batch_id, { agent_ontology_doc_uri: "siyuan://blocks/" + DOC }), /source document/);
    const repeat = await f.write([edit(FIRST, "Two")], initial.batch_id);
    assert.equal(repeat.batch_uri, initial.batch_uri);
    assert.equal((await f.getPendingBatch(initial.batch_id)).items.length, 1);
    await assert.rejects(f.decide(initial, "reject"), /Stale/);
    await f.write([edit(SECOND, "Still pending")], initial.batch_id);
    const next = await f.write([edit(FIRST, "Three")]);
    const old = await f.load().getPendingBatch(initial.batch_id);
    assert.deepEqual(old.items[0].decision, { status: "superseded", superseded_by: { batch_id: next.batch_id, item_id: next.results[0].item_ids[0] } });
    await assert.rejects(f.decide(repeat, "accept"), /Stale/);
    assert.equal(f.attrs(FIRST)[BATCH], next.batch_id);
    assert.equal(f.attrs(FIRST)[BEFORE], "Before");
    await f.decide(next, "reject");
    assert.equal(f.row(FIRST).content, "Before");
    assert(!f.attrs(FIRST)[BATCH]);
});

test("repeated targets in a request expose only the last review identity", async t => {
    const f = fixture(t);
    const result = await f.write([edit(FIRST, "One"), edit(FIRST, "Two")]);
    const batch = await f.getPendingBatch(result.batch_id);
    assert.equal(batch.items.length, 1);
    assert.deepEqual(result.results.flatMap(r => r.item_ids), [batch.items[0].item_id]);
    await f.decide(result, "reject");
    assert.equal(f.row(FIRST).content, "Original");
});

test("serialize overwrite with review; self-revert removes active ownership", async t => {
    const f = fixture(t);
    const first = await f.write([edit(FIRST, "One")]);
    const replacement = f.write([edit(FIRST, "Two")]);
    await assert.rejects(f.decide(first, "reject"), /missing file/);
    const latest = await replacement;
    assert.equal(f.row(FIRST).content, "Two");
    const reset = await f.write([edit(FIRST, "Original")], latest.batch_id);
    assert.deepEqual(reset.results[0].item_ids, []);
    assert(!f.attrs(FIRST)[BATCH]);
    assert.deepEqual(await f.listPendingBatches(), []);
});

test("document writes run once before review; only the deleted path survives as a label", async t => {
    const f = fixture(t);
    const invalid = await f.write([{ ...move, destination_id: CHILD }]);
    assert.equal(invalid.results[0].status, "failed");
    assert.equal(f.files.size, 0);
    const r = await f.write([move, { ...remove, id: CHILD }, edit(FIRST, "Outside proposal")]);
    const changes = [
        { route: "moveDocsByID", body: { fromIDs: [DOC], toID: DEST } },
        { route: "removeDocByID", body: { id: CHILD } },
    ];
    assert.deepEqual(f.changes(), changes);
    assert.deepEqual(r.results.map(op => [op.status, op.block_ids, op.item_ids.length]), [
        ["applied", [DOC], 1], ["applied", [CHILD], 1], ["applied", [FIRST], 1],
    ]);
    assert.deepEqual(f.attrs(DOC), {});
    assert.deepEqual(f.attrs(CHILD), {});
    assert(!f.row(CHILD));
    assert.doesNotMatch([...f.files.values()][0].value, /Child text|Outside proposal|Original/);
    const remaining = await f.load().decide(r, "reject");
    assert.deepEqual(remaining.items.map(i => i.decision.status), ["pending", "pending", "rejected"]);
    assert.equal(f.row(FIRST).markdown, "Original");
    assert.deepEqual(await f.load().getPendingLabels(r.batch_id), { [r.results[1].item_ids[0]]: "/Child" });
    assert.deepEqual(await f.load().listPendingBatches(), [remaining]);
    await f.decide(r, "accept", r.results.slice(0, 2).flatMap(op => op.item_ids));
    assert.deepEqual(f.changes(), changes);
    assert.equal(f.files.size, 0);
});

function createNode(f) {
    for (const id of [DOC, DEST]) f.request("setBlockAttrs", { id, attrs: { "custom-canvas": "0,0,60,60" } });
    return f.write([{ action: "create_node", near: DOC, notebook: BOX, path: "/Created", type: "project", markdown: "New text" }]);
}

const removeCreated = { action: "delete_document", id: CREATED };

test("deleting our unaccepted creation across batches leaves no notification or file", async t => {
    const f = fixture(t);
    await createNode(f);
    const deleted = await f.load().write([removeCreated]);
    assert.deepEqual(deleted.results, [{ status: "applied", block_ids: [CREATED], item_ids: [] }]);
    assert(!f.row(CREATED));
    assert.equal(f.files.size, 0);
});

test("reconciliation prunes externally deleted creations and preserves unrelated edits", async t => {
    const f = fixture(t);
    const { batch_id } = await createNode(f);
    const editResult = await f.write([edit(FIRST, "Keep")], batch_id);
    f.request("removeDocByID", { id: CREATED });
    const remaining = await f.load().getPendingBatch(batch_id);
    assert.deepEqual(remaining.items.map(item => item.target.id), [FIRST]);
    assert.deepEqual(await f.load().listPendingBatches(), [remaining]);
    await f.decide(editResult, "accept");
    await createNode(f);
    f.request("removeDocByID", { id: CREATED });
    assert.deepEqual(await f.load().listPendingBatches(), []);
    assert.equal(f.files.size, 0);
});

test("refresh drops an owned orphan, keeps the empty baseline and removes the last orphan's file", async t => {
    const f = fixture(t);
    f.request("setBlockAttrs", { id: FIRST, attrs: { [URI]: "https://example.org/prior", memo: "keep" } });
    f.request("updateBlock", { id: SECOND, dataType: "markdown", data: "" });
    const { batch_id, results } = await f.write([edit(FIRST, "Live"), edit(SECOND, "Keep")]);
    f.request("setBlockAttrs", { id: FIRST, attrs: { [BEFORE]: "" } });
    const [batch] = await f.load().listPendingBatches();
    assert.deepEqual(batch.items.map(item => item.target.id), [SECOND]);
    assert.deepEqual(JSON.parse([...f.files.values()][0].value).items, batch.items);
    assert.deepEqual(f.attrs(FIRST), { [BATCH]: "", [BEFORE]: "", [PRIOR]: "", [URI]: agent_uri, memo: "keep" });
    assert.equal(f.row(FIRST).markdown, "Live");
    assert.deepEqual(await f.load().getPendingBaselines(batch_id), { [results[1].item_ids[0]]: "" });
    f.request("setBlockAttrs", { id: SECOND, attrs: { [BEFORE]: "" } });
    assert.deepEqual((await f.load().getPendingBatch(batch_id)).items, []);
    assert.equal(f.row(SECOND).markdown, "Keep");
    assert.equal(f.files.size, 0);
});

test("incompatible markers are cleared only for the owning batch without deciding any edits", async t => {
    const f = fixture(t);
    const { batch_id } = await f.write([edit(FIRST, "Live"), { action: "delete", id: SECOND },
        { action: "append", parentID: DOC, markdown: "New" }]);
    f.request("setBlockAttrs", { id: FIRST, attrs: { [BATCH]: "newer", [BEFORE]: "__NEW__" } });
    f.request("setBlockAttrs", { id: SECOND, attrs: { [BEFORE]: "__NEW__" } });
    f.request("setBlockAttrs", { id: EXTRA, attrs: { [BEFORE]: "Not new" } });
    const newer = f.attrs(FIRST);
    const count = f.calls.length;
    assert.deepEqual(await f.load().getPendingBaselines(batch_id), {});
    assert.equal(f.files.size, 0);
    assert.deepEqual(f.attrs(FIRST), newer);
    for (const id of [SECOND, EXTRA]) assert(!f.attrs(id)[BATCH] && !f.attrs(id)[BEFORE]);
    assert(!f.calls.slice(count).some(c => ["updateBlock", "deleteBlock"].includes(c.route)));
});

test("read failure leaves Pending intact until the block is confirmed gone", async t => {
    const f = fixture(t);
    await f.write([edit(FIRST, "Live")]);
    const fetch = f.client.fetch;
    f.client.fetch = async () => { throw Error("offline"); };
    await assert.rejects(f.listPendingBatches(), /offline/);
    f.client.fetch = fetch;
    assert.equal((await f.load().listPendingBatches()).length, 1);
    f.request("deleteBlock", { id: FIRST });
    const count = f.calls.length;
    assert.deepEqual(await f.load().listPendingBatches(), []);
    assert.equal(f.files.size, 0);
    assert(!f.calls.slice(count).some(c => ["getBlockAttrs", "setBlockAttrs"].includes(c.route)));
});

test("accepted creations and other sources still produce deletion notifications", async t => {
    const f = fixture(t);
    for (const other of [undefined, { agent_uri: agent_uri + "/other" }, { agent_ontology_doc_uri: "siyuan://blocks/" + DOC }]) {
        const r = await createNode(f);
        if (!other) await f.decide(r, "accept");
        const deleted = await f.write([removeCreated], undefined, other);
        const [batch] = await f.listPendingBatches();
        assert.deepEqual(batch.items.map(item => item.target.action), ["delete_document"]);
        await f.decide(deleted, "accept");
        assert.equal(f.files.size, 0);
    }
});

test("Reject all keeps live creation pending and restores subsequent edits; Accept all clears the file", async t => {
    const f = fixture(t);
    const r = await createNode(f);
    assert.deepEqual(r.results[0].block_ids, [CREATED]);
    for (const id of [CREATED, EXTRA]) for (const key of [BATCH, BEFORE, URI]) assert(!f.attrs(id)[key]);
    const next = await f.write([edit(EXTRA, "Continued"), edit(FIRST, "Outside proposal")], r.batch_id);
    f.storage.reverseKeys = true;
    const pending = await f.load().decide(r, "reject", [...r.results, ...next.results].flatMap(op => op.item_ids));
    assert.deepEqual(pending.items.map(i => i.decision), [{ status: "pending" }, { status: "rejected" }, { status: "rejected" }]);
    assert.equal(f.row(EXTRA).markdown, "New text");
    assert.equal(f.row(FIRST).markdown, "Original");
    assert.deepEqual(await f.load().listPendingBatches(), [pending]);
    const final = await f.write([edit(EXTRA, "Keep")], r.batch_id);
    await f.decide(r, "accept", [...r.results, ...final.results].flatMap(op => op.item_ids));
    assert.equal(f.row(EXTRA).markdown, "Keep");
    assert.deepEqual(f.changes(), []);
    assert.equal(f.files.size, 0);
});

test("reject preserves the first heading, Markdown and provenance across edit and delete replacements", async t => {
    const f = fixture(t);
    const markdown = "## **Heading** with [a link](https://example.org)";
    f.request("updateBlock", { id: FIRST, data: markdown, dataType: "markdown" });
    f.request("setBlockAttrs", { id: FIRST, attrs: { [URI]: "https://example.org/previous", memo: "keep" } });
    const a = await f.write([edit(FIRST, "Proposed")]);
    await f.write([edit(FIRST, "Revised")], a.batch_id);
    const b = await f.write([{ action: "delete", id: FIRST }], undefined, { agent_uri: agent_uri + "/other" });
    assert.equal(f.attrs(FIRST)[BEFORE], markdown);
    assert.equal(f.attrs(FIRST)[PRIOR], "https://example.org/previous");
    await f.load().decide(b, "reject");
    assert.equal(f.row(FIRST).type, "h");
    assert.equal(f.row(FIRST).markdown, markdown);
    assert.equal(f.attrs(FIRST).memo, "keep");
    assert.equal(f.attrs(FIRST)[URI], "https://example.org/previous");
    assert(!f.attrs(FIRST)[PRIOR]);
    assert(!f.attrs(FIRST)[BEFORE] && !f.attrs(FIRST)[BATCH]);
    await f.decide(await f.write([edit(FIRST, "Accepted")]), "accept");
    assert.equal(f.attrs(FIRST)[URI], agent_uri);
    assert(!f.attrs(FIRST)[PRIOR]);
});

test("reject a heading after a delayed sibling edit changes only its hash", async t => {
    const f = fixture(t);
    f.request("updateBlock", { id: FIRST, dataType: "markdown", data: "## Before" });
    f.db.prepare("UPDATE blocks SET root_id=?, parent_id=?, path=? WHERE id=?").run(DOC, DOC, f.row(DOC).path, SECOND);
    const heading = await f.write([edit(FIRST, "## After")]);
    assert.equal(f.row(FIRST).markdown, "## After");
    await new Promise(resolve => setTimeout(resolve, 1200));
    const paragraph = await f.write([edit(SECOND, "Next")], heading.batch_id);
    f.db.prepare("UPDATE blocks SET hash=hash+1 WHERE id=?").run(FIRST);
    await f.load().decide(heading, "reject");
    assert.equal(f.row(FIRST).markdown, "## Before");
    assert.equal(f.attrs(SECOND)[BATCH], heading.batch_id);
    await f.decide(paragraph, "accept");
    assert.equal(f.row(SECOND).markdown, "Next");
    assert.equal(f.files.size, 0);
});

test("one batch continues across heading siblings", async t => {
    const f = fixture(t);
    f.request("updateBlock", { id: FIRST, dataType: "markdown", data: "## Original" });
    f.db.prepare("UPDATE blocks SET root_id=?, parent_id=?, path=? WHERE id=?").run(DOC, FIRST, f.row(DOC).path, SECOND);
    const start = await f.write([edit(FIRST, "## Updated"), edit(SECOND, "Body")]);
    assert.deepEqual(start.results.map(r => r.status), ["applied", "applied"]);
    await assert.rejects(f.write([edit(FIRST, "Other")], start.batch_id, { reason: "Unrelated change" }), /reason/);
    const continued = await f.load().write([edit(SECOND, "**Revised**"), edit(FIRST, "## Revised")], start.batch_id);
    assert.deepEqual(continued.results.map(r => r.status), ["applied", "applied"]);
    const [batch] = await f.load().listPendingBatches();
    assert.equal(batch.agent_uri, agent_uri);
    assert.equal(batch.agent_ontology_doc_uri, agent_ontology_doc_uri);
    assert.equal(batch.reason, reason);
    assert.equal(batch.batch_id, start.batch_id);
    assert.deepEqual(batch.items.map(i => i.target.id), [SECOND, FIRST]);
    assert.deepEqual(batch.items.map(i => i.decision.status), ["pending", "pending"]);
    assert.equal(f.attrs(FIRST)[BEFORE], "## Original");
    assert.equal(f.attrs(SECOND)[BEFORE], "Child text");
    await f.decide(continued, "reject");
    assert.equal(f.row(FIRST).markdown, "## Original");
    assert.equal(f.row(SECOND).markdown, "Child text");
});

test("inline ancestor and descendant writes conflict in either order before mutation", async t => {
    const f = fixture(t);
    f.db.prepare("UPDATE blocks SET root_id=?, parent_id=?, path=? WHERE id=?").run(DOC, FIRST, f.row(DOC).path, SECOND);
    for (const [a,b] of [[FIRST, SECOND], [SECOND, FIRST]]) {
        const r = await f.write([edit(a, "One"), edit(b, "Two")]);
        assert.match(r.results[1].error, /Overlapping/);
        assert(!f.attrs(b)[BATCH]);
        await f.decide(r, "reject", r.results[0].item_ids);
        assert.equal(f.files.size, 0);
    }
});

test("discarding batch metadata loses neither multiline Markdown nor original provenance", async t => {
    const f = fixture(t);
    const code = '```js\nconst x = "secret";\n```';
    const uri = "https://example.org/prior";
    f.request("updateBlock", { id: FIRST, dataType: "markdown", data: code });
    f.request("setBlockAttrs", { id: FIRST, attrs: { [URI]: uri } });
    const first = await f.write([edit(FIRST, "Proposal")]);
    const file = "pending-batches/" + first.batch_id + ".json";
    const { value } = f.files.get(file);
    assert.deepEqual(PendingBatch.parse(JSON.parse(value)), await f.getPendingBatch(first.batch_id));
    assert.doesNotMatch(value, /secret|Proposal|prior|markdown/);
    assert.deepEqual(await f.load().getPendingBaselines(first.batch_id), { [first.results[0].item_ids[0]]: code });
    await f.storage.remove(file);
    assert.equal(f.attrs(FIRST)[BEFORE], code);
    assert.equal(f.attrs(FIRST)[PRIOR], uri);
    const next = await f.load().write([edit(FIRST, "New proposal")], undefined, { agent_uri: agent_uri + "/next" });
    await f.load().decide(next, "reject");
    assert.equal(f.row(FIRST).markdown, code);
    assert.equal(f.attrs(FIRST)[URI], uri);
    assert.equal(f.files.size, 0);
});

test("live baseline and attribute removal govern rollback and resolution", async t => {
    const f = fixture(t);
    const batch = await f.write([edit(FIRST, "Changed"), edit(SECOND, "Changed")]);
    f.request("setBlockAttrs", { id: FIRST, attrs: { [BEFORE]: "**Live**" } });
    assert.equal((await f.load().getPendingBaselines(batch.batch_id))[batch.results[0].item_ids[0]], "**Live**");
    await f.load().decide(batch, "reject", batch.results[0].item_ids);
    assert.equal(f.row(FIRST).markdown, "**Live**");
    f.request("setBlockAttrs", { id: SECOND, attrs: { [BEFORE]: "", [BATCH]: "" } });
    assert.deepEqual(await f.load().listPendingBatches(), []);
    assert.equal(f.files.size, 0);
});

for (const decision of ["accept", "reject"]) {
    test(decision + " releases edited, deleted and new blocks without touching later human changes", async t => {
        const f = fixture(t);
        const r = await f.write([edit(FIRST, "Proposal"), { action: "delete", id: SECOND },
            { action: "append", parentID: DOC, markdown: "New" }]);
        assert.equal(f.attrs(EXTRA)[BEFORE], "__NEW__");
        assert.equal(f.attrs(EXTRA)[URI], agent_uri);
        assert.equal(f.attrs(EXTRA)[BATCH], r.batch_id);
        f.db.prepare("UPDATE blocks SET hash=hash+1, markdown='Human text', content='Human text' WHERE type='p'").run();
        const count = f.calls.length;
        const resolved = await f.load().decide(r, decision);
        assert.deepEqual(resolved.items.map(i => i.decision.status), Array(3).fill(decision === "accept" ? "accepted" : "rejected"));
        assert(!f.calls.slice(count).some(c => ["deleteBlock", "updateBlock"].includes(c.route)));
        for (const id of [FIRST, SECOND, EXTRA]) {
            assert.equal(f.row(id).content, "Human text");
            assert(!f.attrs(id)[BEFORE] && !f.attrs(id)[BATCH]);
            assert.equal(f.attrs(id)[URI], decision === "accept" ? agent_uri : "");
        }
    });
}

test("native replacement that drops all review attributes resolves without rewriting the human block", async t => {
    const f = fixture(t);
    const pending = await f.write([{ action: "delete", id: FIRST }]);
    f.request("updateBlock", { id: FIRST, data: "Human replacement", dataType: "markdown" });
    const count = f.calls.length;
    const resolved = await f.decide(pending, "reject");
    assert.equal(resolved.items[0].decision.status, "rejected");
    assert.equal(f.row(FIRST).markdown, "Human replacement");
    assert(!f.calls.slice(count).some(c => ["updateBlock", "setBlockAttrs"].includes(c.route)));
});

test("only active batch files remain after resolution and supersession", async t => {
    const f = fixture(t);
    const first = await f.write([edit(FIRST, "Earlier")]);
    const other = await f.write([edit(SECOND, "Other")]);
    await f.write([edit(FIRST, "Latest")], first.batch_id);
    assert.deepEqual((await f.listPendingBatches()).map(b => b.batch_id), [other.batch_id, first.batch_id]);
    const resolved = await f.decide(other, "accept");
    assert.equal(resolved.items[0].decision.status, "accepted");
    assert.deepEqual([...f.files.keys()], ["pending-batches/" + first.batch_id + ".json"]);
    const next = await f.write([edit(FIRST, "Replaced")]);
    assert.deepEqual([...f.files.keys()], ["pending-batches/" + next.batch_id + ".json"]);
    await f.load().decide(next, "reject");
    assert.equal(f.files.size, 0);
});

test("failed geometry after creation leaves no live review items or empty file", async t => {
    const f = fixture(t);
    f.storage.failGeometry = true;
    const r = await createNode(f);
    assert.equal(r.results[0].status, "failed");
    assert.match(r.results[0].error, /geometry failed/);
    assert.equal(f.files.size, 0);
    for (const id of [CREATED, EXTRA]) assert(!f.attrs(id)[BATCH] && !f.attrs(id)[BEFORE] && !f.attrs(id)[URI]);
    assert.deepEqual(f.changes(), []);
});
