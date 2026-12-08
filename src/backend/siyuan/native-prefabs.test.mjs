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

test("node types round-trip through native tags while preserving user tags", async t => {
    const id = "20261203042339-qq2264v";
    const attrs = { tags: "research,topic/design" };
    t.mock.method(globalThis, "fetch", async (route, options) => {
        const body = JSON.parse(options.body);
        if (route === "/api/attr/setBlockAttrs") {
            assert.deepEqual(Object.keys(body.attrs), ["tags"]);
            Object.assign(attrs, body.attrs);
        } else assert.equal(route, "/api/attr/getBlockAttrs");
        return Response.json({ code: 0, data: attrs });
    });
    assert.equal((await readNodeMetadata(id)).nodeType, undefined);
    await writeNodeType(id, " project ");
    assert.equal(attrs.tags, "research,topic/design,type/project");
    assert.equal((await readNodeMetadata(id)).nodeType, "project");
    await writeNodeType(id, "person");
    assert.equal(attrs.tags, "research,topic/design,type/person");
    assert.equal((await readNodeMetadata(id)).nodeType, "person");
    await writeNodeType(id, "");
    assert.equal(attrs.tags, "research,topic/design");
    assert.equal((await readNodeMetadata(id)).nodeType, undefined);
    t.mock.method(globalThis, "fetch", async () => Response.json({ code: -1, msg: "Read only" }));
    await assert.rejects(writeNodeType(id, "project"), /Read only/);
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
