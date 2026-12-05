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

function adapter(saveData, { loadData = async () => ({}), readIndex = async () => ({ nodes: [], edges: [] }), eventBus } = {}) {
    const exports = {};
    runInNewContext(outputText, { exports, setTimeout, clearTimeout, require(name) {
        if (name === "siyuan") return {};
        if (name === "./canvas-camera") return { createCanvasCamera: () => ({}) };
        if (name === "./vault-index") return { readVaultIndex: readIndex };
        if (name === "./documents") return {};
        throw new Error(name);
    } });
    return exports.createVaultGraph({ loadData, saveData, eventBus }, () => {});
}

test("latest drags stay readable during delayed saves and queued writes coalesce without readback", async () => {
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
    const second = graph.saveGeometry({ new: { ...geometry, x: 320 } });
    const third = graph.saveGeometry({ other: { ...geometry, x: 640 } });
    const latest = { new: { ...geometry, x: 320 }, other: { ...geometry, x: 640 } };
    assert.deepEqual(plain((await graph.readGraph()).geometry), latest);
    release();
    await Promise.all([first, duplicate, second, third]);
    assert.deepEqual(saved, [{ new: geometry }, latest]);
    await graph.saveGeometry(latest);
    assert.equal(saved.length, 2);
});

test("tab and dock share cached reads until a genuine document notification invalidates the index", async () => {
    let loads = 0, reads = 0, label = "Before";
    const events = new Map(), snapshots = [];
    const eventBus = {
        on(type, listener) { const handlers = events.get(type) ?? new Set(); handlers.add(listener); events.set(type, handlers); },
        off(type, listener) { events.get(type).delete(listener); },
    };
    const graph = adapter(async () => {}, {
        loadData: async () => { loads++; return {}; },
        readIndex: async () => { reads++; return { nodes: [{ id: "new", label }], edges: [] }; }, eventBus,
    });
    const stopTab = graph.subscribe(() => { snapshots.push(graph.readGraph()); });
    const stopDock = graph.subscribe(() => { snapshots.push(graph.readGraph()); });
    await Promise.all([graph.readGraph(), graph.readGraph()]);
    await graph.saveGeometry({ new: geometry });
    await graph.readGraph();
    assert.deepEqual([loads, reads], [1, 1]);
    label = "After";
    for (const listener of events.get("ws-main")) listener({ detail: { cmd: "transactions" } });
    await new Promise(resolve => setTimeout(resolve, 130));
    const updated = await Promise.all(snapshots);
    assert.equal(updated.length, 2);
    assert.deepEqual(updated.map(value => value.nodes[0].label), ["After", "After"]);
    assert.deepEqual([loads, reads], [1, 2]);
    stopTab(); stopDock();
    assert.ok([...events.values()].every(handlers => handlers.size === 0));
});

test("failed saves retain the latest local geometry and unchanged retry persists it", async () => {
    let attempts = 0;
    const graph = adapter(async () => ({ code: ++attempts === 1 ? -1 : 0 }));
    await assert.rejects(graph.saveGeometry({ new: geometry }), /Could not save node geometry/);
    assert.deepEqual(plain((await graph.readGraph()).geometry), { new: geometry });
    await graph.saveGeometry({ new: geometry });
    assert.equal(attempts, 2);
    assert.deepEqual(plain((await graph.readGraph()).geometry), { new: geometry });
    await graph.saveGeometry({ new: geometry });
    assert.equal(attempts, 2);
});
