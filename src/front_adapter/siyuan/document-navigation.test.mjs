import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("./document-navigation.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS },
});

function adapter(fetch, files) {
    const exports = {};
    runInNewContext(outputText, { exports, fetch, require(name) {
        assert.equal(name, "siyuan");
        return { getAllModels: () => ({ files }) };
    } });
    return exports.revealDocument;
}

test("native lookup reveals a nested document in file models without an editor API", async () => {
    const requests = [], selected = [];
    let path = "/parent/child.sy";
    const reveal = adapter(async (route, options) => {
        requests.push([route, JSON.parse(options.body)]);
        assert.equal(options.method, "POST");
        return Response.json({ code: 0, data: { box: "notebook", path } });
    }, [1, 2].map(model => ({ async selectItem(...args) { selected.push([model, ...args]); } })));
    await reveal("opaque-node-id");
    path = "/moved/child.sy";
    await reveal("opaque-node-id");
    assert.deepEqual(requests, Array.from({ length: 2 }, () => ["/api/block/getBlockInfo", { id: "opaque-node-id" }]));
    assert.deepEqual(selected, [[1, "notebook", "/parent/child.sy"], [2, "notebook", "/parent/child.sy"],
        [1, "notebook", "/moved/child.sy"], [2, "notebook", "/moved/child.sy"]]);
});

test("unload before or during lookup prevents native selection", async () => {
    let active = false, requests = 0;
    const reveal = adapter(async () => {
        requests++;
        active = false;
        return Response.json({ code: 0, data: { box: "notebook", path: "/child.sy" } });
    }, [{ selectItem() { assert.fail("unloaded plugin must not reveal"); } }]);
    await reveal("node", () => active);
    assert.equal(requests, 0);
    active = true;
    await reveal("node", () => active);
    assert.equal(requests, 1);
});

test("failed lookups never reveal and native selection failures reach the caller", async () => {
    for (const result of [{ code: -1, msg: "Missing document" }, { code: 0, data: { box: "notebook" } }]) {
        const reveal = adapter(async () => Response.json(result), [{ selectItem() { assert.fail("invalid lookup"); } }]);
        await assert.rejects(reveal("node"), /Missing document|Could not locate document/);
    }
    await assert.rejects(adapter(async () => new Response(null, { status: 500 }), [])("node"), /HTTP 500/);
    const reveal = adapter(async () => Response.json({ code: 0, data: { box: "notebook", path: "/child.sy" } }),
        [{ async selectItem() { throw new Error("File tree unavailable"); } }]);
    await assert.rejects(reveal("node"), /File tree unavailable/);
});
