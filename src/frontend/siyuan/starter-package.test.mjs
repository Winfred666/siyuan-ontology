import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./starter-package.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
const code = outputText.replace(/import .* from "\.\/setup-api";/, `const setupRequest = async (path, data, signal) => {
    const response = await fetch(path, { method: "POST", signal, body: JSON.stringify(data) });
    return (await response.json()).data;
};`);
const { readStarterResource, installStarterPackage, findStarterPackage } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

test("native zip import targets the selected notebook; repeat opens existing IDs without upload", async t => {
    const original = globalThis.fetch, calls = [];
    t.after(() => { globalThis.fetch = original; });
    let ids = [];
    globalThis.fetch = async (path, init) => {
        calls.push({ path, init });
        if (path.endsWith("flushTransaction")) return Response.json({ code: 0, data: null });
        if (path.endsWith("sql")) {
            assert.match(JSON.parse(init.body).stmt, /b.box = '20261203042420-ae0nomz'/);
            assert.match(JSON.parse(init.body).stmt, /custom-ontology-starter/);
            return Response.json({ code: 0, data: ids.map(id => ({ id })) });
        }
        assert.equal(path, "/api/import/importSY");
        assert.equal(init.body.get("notebook"), "20261203042420-ae0nomz");
        assert.equal(init.body.get("toPath"), "/");
        assert.equal(init.body.get("file").name, "knowledge-base.sy.zip");
        ids = ["native-root"];
        return Response.json({ code: 0, data: null });
    };
    const signal = new AbortController().signal, archive = new Blob([new Uint8Array([80, 75, 3, 4])]);
    assert.equal(await installStarterPackage("20261203042420-ae0nomz", archive, signal), "native-root");
    assert.equal(await installStarterPackage("20261203042420-ae0nomz", archive, signal), "native-root");
    assert.equal(calls.filter(call => call.path.endsWith("importSY")).length, 1);
    ids.push("ambiguous-root");
    await assert.rejects(findStarterPackage("20261203042420-ae0nomz", signal), /Multiple starter packages/);
});

test("missing packaging and host HTML fallback are not a starter resource; reads never import", async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    for (const response of [new Response(null, { status: 404 }), new Response("<!doctype html>")]) {
        globalThis.fetch = async (path, init) => {
            assert.equal(path, "/plugins/ontology/starter/knowledge-base.sy.zip");
            assert.equal(init.method, undefined);
            return response;
        };
        assert.equal(await readStarterResource(new AbortController().signal), null);
    }
});
