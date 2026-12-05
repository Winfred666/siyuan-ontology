import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("./vault-graph.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS },
});
const plain = value => JSON.parse(JSON.stringify(value));
const geometry = { x: 20, y: 60, width: 280, height: 160 };

function adapter(saveData) {
    const exports = {};
    runInNewContext(outputText, { exports, require(name) {
        if (name === "siyuan") return {};
        if (name === "./canvas-camera") return { createCanvasCamera: () => ({}) };
        if (name === "./vault-index") return { readVaultIndex: async () => ({ nodes: [], edges: [] }) };
        if (name === "./documents") return {};
        throw new Error(name);
    } });
    return exports.createVaultGraph({ loadData: async () => ({}), saveData }, () => {});
}

test("dock and tab initialize the same node with one save; concurrent updates merge and readers await commit", async () => {
    const saved = [];
    let release, entered;
    const held = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    const graph = adapter(async (key, value) => {
        assert.equal(key, "graph_base");
        saved.push(plain(value));
        entered();
        await held;
    });
    const first = graph.saveGeometry({ new: geometry });
    await started;
    const duplicate = graph.saveGeometry({ new: { ...geometry } });
    const second = graph.saveGeometry({ other: { ...geometry, x: 320 } });
    let readFinished = false;
    const read = graph.readGraph().then(value => { readFinished = true; return value; });
    await Promise.resolve();
    assert.equal(readFinished, false);
    release();
    await Promise.all([first, duplicate, second]);
    assert.equal(saved.length, 2);
    assert.deepEqual(saved[0], { new: geometry });
    assert.deepEqual(saved[1], { new: geometry, other: { ...geometry, x: 320 } });
    assert.deepEqual(plain((await read).geometry), saved[1]);
});

test("failed initialization does not poison geometry or prevent a successful retry", async () => {
    let attempts = 0;
    const graph = adapter(async () => ({ code: ++attempts === 1 ? -1 : 0 }));
    await assert.rejects(graph.saveGeometry({ new: geometry }), /Could not save node geometry/);
    assert.deepEqual(plain((await graph.readGraph()).geometry), {});
    await graph.saveGeometry({ new: geometry });
    assert.equal(attempts, 2);
    assert.deepEqual(plain((await graph.readGraph()).geometry), { new: geometry });
    await graph.saveGeometry({ new: geometry });
    assert.equal(attempts, 2);
});
