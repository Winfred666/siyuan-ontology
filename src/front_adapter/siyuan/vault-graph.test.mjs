import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const compile = async name => ts.transpileModule(await readFile(new URL(`./${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS },
}).outputText;
const graphSource = await compile("vault-graph"), nativeSource = await compile("node-type");
const plain = value => JSON.parse(JSON.stringify(value));
const geometry = { x: -20, y: 60.5, width: 280, height: 160 };

function adapter({ fetch = async () => Response.json({ code: 0 }), readIndex = async () => ({ nodes: [], edges: [], geometry: {} }), eventBus } = {}) {
    const native = {};
    runInNewContext(nativeSource, { exports: native, fetch });
    const exports = {};
    runInNewContext(graphSource, { exports, setTimeout, clearTimeout, require(name) {
        if (name === "siyuan") return {};
        if (name === "./canvas-camera") return { createCanvasCamera: () => ({}) };
        if (name === "./vault-index") return { readVaultIndex: readIndex };
        if (name === "./node-type") return native;
        if (name === "./documents") return {};
        throw new Error(name);
    } });
    return exports.createVaultGraph({ eventBus }, () => {});
}

test("native writes preserve optimistic drags, coalesce queued changes and skip unchanged geometry", async () => {
    const saved = [];
    let release, entered;
    const held = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { entered = resolve; });
    const graph = adapter({ fetch: async (route, options) => {
        assert.equal(route, "/api/attr/setBlockAttrs");
        saved.push(JSON.parse(options.body));
        entered();
        await held;
        return Response.json({ code: 0 });
    } });
    const first = graph.saveGeometry({ new: geometry });
    await started;
    const duplicate = graph.saveGeometry({ new: { ...geometry } });
    const second = graph.saveGeometry({ new: { ...geometry, x: 320 } });
    const third = graph.saveGeometry({ other: { ...geometry, x: 640 } });
    const latest = { new: { ...geometry, x: 320 }, other: { ...geometry, x: 640 } };
    assert.deepEqual(plain((await graph.readGraph()).geometry), latest);
    release();
    await Promise.all([first, duplicate, second, third]);
    assert.deepEqual(saved, [
        { id: "new", attrs: { "custom-canvas": "-20,60.5,280,160" } },
        { id: "new", attrs: { "custom-canvas": "320,60.5,280,160" } },
        { id: "other", attrs: { "custom-canvas": "640,60.5,280,160" } },
    ]);
    await graph.saveGeometry(latest);
    assert.equal(saved.length, 3);
});

test("native attribute and sync notifications replace saved geometry for both tab and dock", async () => {
    let reads = 0, saved = geometry;
    const eventBus = new EventEmitter(), snapshots = [];
    const graph = adapter({ readIndex: async () => { reads++; return { nodes: [{ id: "new" }], edges: [], geometry: { new: { ...saved } } }; }, eventBus });
    const stopTab = graph.subscribe(() => { snapshots.push(graph.readGraph()); });
    const stopDock = graph.subscribe(() => { snapshots.push(graph.readGraph()); });
    await Promise.all([graph.readGraph(), graph.readGraph()]);
    await graph.saveGeometry({ new: geometry });
    assert.equal(reads, 1);
    for (const [event, detail] of [["ws-main", { cmd: "transactions" }], ["sync-end", {}]]) {
        saved = { ...saved, x: saved.x + 20, width: saved.width + 40 };
        eventBus.emit(event, { detail });
        await new Promise(resolve => setTimeout(resolve, 130));
        const updated = await Promise.all(snapshots.splice(0));
        assert.deepEqual(updated.map(value => plain(value.geometry.new)), [saved, saved]);
    }
    assert.equal(reads, 3);
    stopTab(); stopDock();
    assert.deepEqual(eventBus.eventNames(), []);
});

test("failed native saves retain the latest local geometry and an unchanged retry persists it", async () => {
    let attempts = 0;
    const graph = adapter({ fetch: async () => Response.json({ code: ++attempts === 1 ? -1 : 0 }) });
    await assert.rejects(graph.saveGeometry({ new: geometry }), /Could not setBlockAttrs/);
    assert.deepEqual(plain((await graph.readGraph()).geometry), { new: geometry });
    await graph.saveGeometry({ new: geometry });
    assert.equal(attempts, 2);
    assert.deepEqual(plain((await graph.readGraph()).geometry), { new: geometry });
    await graph.saveGeometry({ new: geometry });
    assert.equal(attempts, 2);
});
