import assert from "node:assert/strict";
import test from "node:test";

import { registerHooks } from 'node:module';
const hooks = registerHooks({ resolve(name, context, next) {
  return next(name.startsWith('.') && !/\.\w+$/.test(name) ? name + '.ts' : name, context);
} });
const { createPluginBackend } = await import('./backend.ts');
hooks.deregister();
const backend = createPluginBackend({ client: { fetch: (...args) => globalThis.fetch(...args) } });
const { readNodeMetadata, writeNodeType } = backend;

test("custom-ontology-type reads and writes only native attributes", async t => {
    const calls = [];
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    globalThis.fetch = async (route, options) => {
        calls.push([route, JSON.parse(options.body)]);
        return new Response(JSON.stringify({ code: 0, data: { "custom-ontology-type": "project" } }));
    };
    assert.deepEqual(await readNodeMetadata("20261203042339-qq2264v"), { nodeType: "project", icon: undefined, geometry: undefined });
    await writeNodeType("20261203042339-qq2264v", " person ");
    await writeNodeType("20261203042339-qq2264v", "");
    assert.deepEqual(calls, [
        ["/api/attr/getBlockAttrs", { id: "20261203042339-qq2264v" }],
        ["/api/attr/setBlockAttrs", { id: "20261203042339-qq2264v", attrs: { "custom-ontology-type": "person" } }],
        ["/api/attr/setBlockAttrs", { id: "20261203042339-qq2264v", attrs: { "custom-ontology-type": "" } }],
    ]);
    globalThis.fetch = async () => new Response(JSON.stringify({ code: -1, msg: "Read only" }));
    await assert.rejects(writeNodeType("20261203042339-qq2264v", "project"), /Read only/);
});

test("document capability returns native Markdown and rejects failed reads", async t => {
    const host = backend;
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const markdown = '# Document\n\n```text\nignored\n```\n\n```json\n{"cwd":"/tmp/disposable"}\n```';
    globalThis.fetch = async (route, options) => {
        assert.equal(route, "/api/export/exportMdContent");
        assert.deepEqual(JSON.parse(options.body), { id: "20261203042339-qq2264v" });
        return new Response(JSON.stringify({ code: 0, data: { content: markdown } }));
    };
    assert.equal(await host.readDocument("20261203042339-qq2264v"), markdown);
    await assert.rejects(host.readDocument("view-only"), /native document ID/);
    globalThis.fetch = async () => new Response(JSON.stringify({ code: -1, msg: "Missing document" }));
    await assert.rejects(host.readDocument("20261203042339-qq2264v"), /Missing document/);
});
