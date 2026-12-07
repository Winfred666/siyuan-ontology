import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

async function compile(path, require = () => ({})) {
    const exports = {};
    const source = ts.transpileModule(await readFile(new URL(path, import.meta.url), "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS },
    }).outputText;
    runInNewContext(source, { exports, require, setTimeout, clearTimeout });
    return exports;
}
const shared = await compile("../../frontend_core/fgeneral/debounce.ts");
const { createCanvasCamera } = await compile("./canvas-camera.ts", () => shared);
const plain = value => JSON.parse(JSON.stringify(value));

test("restored cameras do not write; changed cameras debounce, flush and reopen without losing other data", async () => {
    let data = { x: -240, y: 60, zoom: 0.5, retained: "native metadata" };
    const writes = [];
    const plugin = {
        async loadData(key) { assert.equal(key, "graph_base_camera"); return { ...data }; },
        async saveData(key, value) { writes.push({ key, value: plain(value) }); data = plain(value); },
    };
    let camera = createCanvasCamera(plugin);
    const save = async viewport => {
        const pending = camera.saveCamera(viewport);
        await camera.flushCamera();
        await pending;
    };
    for (let startup = 0; startup < 3; startup++) {
        camera = createCanvasCamera(plugin);
        await save(await camera.loadCamera());
    }
    assert.equal(writes.length, 0);
    const pan = camera.saveCamera({ x: -120, y: 80, zoom: 0.5 });
    await save({ x: -120, y: 80, zoom: 0.8 });
    await pan;
    assert.deepEqual(writes, [{ key: "graph_base_camera", value: { x: -120, y: 80, zoom: 0.8, retained: "native metadata" } }]);
    await save({ x: -120, y: 80, zoom: 0.8 });
    assert.equal(writes.length, 1);
    await save({ x: -240, y: 60, zoom: 0.5 });
    assert.equal(writes.length, 2);
    camera = createCanvasCamera(plugin);
    assert.deepEqual(plain(await camera.loadCamera()), { x: -240, y: 60, zoom: 0.5 });
    await save(await camera.loadCamera());
    assert.equal(writes.length, 2);
});
