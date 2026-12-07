import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("./document-navigation.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS },
});

function adapter(locateDocument, files) {
    const exports = {};
    runInNewContext(outputText, { exports, require: () => ({ getAllModels: () => ({ files }) }) });
    return (id, active) => exports.revealDocument({ locateDocument }, id, active);
}

test("native lookup reveals a nested document in file models without an editor API", async () => {
    const requests = [], selected = [];
    let path = "/parent/child.sy";
    const reveal = adapter(async id => {
        requests.push(id);
        return { box: "notebook", path };
    }, [1, 2].map(model => ({ async selectItem(...args) { selected.push([model, ...args]); } })));
    await reveal("opaque-node-id");
    path = "/moved/child.sy";
    await reveal("opaque-node-id");
    assert.deepEqual(requests, ["opaque-node-id", "opaque-node-id"]);
    assert.deepEqual(selected, [[1, "notebook", "/parent/child.sy"], [2, "notebook", "/parent/child.sy"],
        [1, "notebook", "/moved/child.sy"], [2, "notebook", "/moved/child.sy"]]);
});

test("unload before or during lookup prevents native selection", async () => {
    let active = false, requests = 0;
    const reveal = adapter(async () => {
        requests++;
        active = false;
        return { box: "notebook", path: "/child.sy" };
    }, [{ selectItem() { assert.fail("unloaded plugin must not reveal"); } }]);
    await reveal("node", () => active);
    assert.equal(requests, 0);
    active = true;
    await reveal("node", () => active);
    assert.equal(requests, 1);
});

test("failed lookups never reveal and native selection failures reach the caller", async () => {
    const missing = adapter(async () => ({}), [{ selectItem() { assert.fail("invalid lookup"); } }]);
    await assert.rejects(missing("node"), /Could not locate document/);
    const failed = adapter(async () => { throw new Error("Missing document"); }, []);
    await assert.rejects(failed("node"), /Missing document/);
    const reveal = adapter(async () => ({ box: "notebook", path: "/child.sy" }),
        [{ async selectItem() { throw new Error("File tree unavailable"); } }]);
    await assert.rejects(reveal("node"), /File tree unavailable/);
});
