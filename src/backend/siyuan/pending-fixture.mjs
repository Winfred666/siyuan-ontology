import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

const hooks = registerHooks({ resolve(name, context, next) {
    return next(name.startsWith(".") && !/\.\w+$/.test(name) ? name + ".ts" : name, context);
} });
const { createPluginBackend } = await import("./backend.ts");
const { pendingBatches } = await import("./pending-batches.ts");
const { PendingBatch, SiYuanProtocol, WriteBatchResult } = await import("../../contracts/pending-batch.ts");
hooks.deregister();

export const [BOX, DOC, CHILD, DEST, FIRST, SECOND, CREATED, EXTRA] = [..."abcdefgh"].map(c => "20261213000000-" + c.repeat(7));
export const agent_uri = "https://example.org/session/review";
export const reason = "Archive experiments";
export const blockUri = id => `${SiYuanProtocol.value}//blocks/${id}`;
export const agent_ontology_doc_uri = blockUri(DEST);

export function fixture(t) {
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
            case "removeDocByID":
                if (storage.failRemoval) throw Error("removal failed");
                return db.prepare("DELETE FROM blocks WHERE root_id=? OR path LIKE ?").run(id, row(id).path.slice(0,-3) + "/%");
            case "deleteBlock": return db.prepare("DELETE FROM blocks WHERE id=?").run(id);
            case "moveDocsByID": {
                const [from] = body.fromIDs;
                const prefix = row(from).path.slice(0,-3);
                const dest = row(body.toID).path.slice(0,-3) + "/" + from;
                return db.prepare("UPDATE blocks SET path=?||substr(path,?) WHERE root_id=? OR path LIKE ?")
                    .run(dest, prefix.length + 1, from, prefix + "/%");
            }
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
