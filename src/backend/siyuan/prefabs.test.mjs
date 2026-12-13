import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({ resolve(name, context, next) {
    return next(name.startsWith(".") && !/\.\w+$/.test(name) && context.parentURL.includes("/src/") ? name + ".ts" : name, context);
} });
const { prefabSlot } = await import("./prefabs.ts");
hooks.deregister();

const schema = `
const { defineComponent, defineAction } = require("@openuidev/lang-core");
const { z } = require("zod/v4");
exports.Text = defineComponent({ name: "Text", props: z.object({ label: z.string() }), component: null });
exports.Save = defineAction({ name: "Save", params: require("zod").object({}) });
exports.Check = defineComponent({ name: "Check", component: null, props: z.object({ url: z.string() })
    .superRefine(async ({url}, ctx) => {
        const response = await fetch(url, { method: "POST", body: "{}" });
        if (!response.ok) throw Error("Offline");
        const { error } = await response.json();
        if (error) ctx.addIssue({ code: "custom", message: error });
    }) });
`;
const bundle = { frontCjs: "opaque", frontCss: "", sourceUri: "file:///example", schemasCjs: schema };

test("one snapshot extends official OpenUI, survives reload and rejects invalid replacements before storage", async () => {
    const files = new Map();
    const storage = {
        async get(path) {
            if (!files.has(path)) throw Error("missing");
            return { json: async () => JSON.parse(files.get(path)) };
        },
        async put(path, value) { files.set(path, value); },
        async remove(path) { files.delete(path); },
    };
    const api = { storage };
    const prefabs = prefabSlot(api);
    await prefabs.load();
    const official = prefabs.library();
    assert.equal(prefabs.snapshot(), undefined);
    await prefabs.put(bundle);
    const active = prefabSlot(api).library();
    assert.equal(active.root, official.root);
    assert.ok(active.components.Text.props.safeParse({ label: "OK" }).success);
    assert.ok(active.toJSONSchema().actions.Save);
    assert.ok(active.components.Check);
    assert.deepEqual(prefabs.snapshot(), bundle);
    for (const invalid of [{ ...bundle, extra: true }, ...["require('react')", "(", "exports.X = {}", schema +
        'exports.Bad = defineComponent({name:"Bad",component:null,props:z.object({ x:z.symbol() })});'
    ].map(schemasCjs => ({ ...bundle, schemasCjs }))]) {
        await assert.rejects(async () => prefabs.put(invalid));
        assert.equal(prefabs.library(), active);
        assert.deepEqual([...files.values()].map(JSON.parse), [bundle]);
    }
    const reloaded = prefabSlot({ storage });
    await reloaded.load();
    assert.ok(reloaded.library().components.Check);
    await reloaded.delete();
    assert.equal(files.size, 0);
    assert.equal(reloaded.snapshot(), undefined);
    assert.equal(reloaded.library(), official);
});

test("async Zod refinements use only bounded loopback requests", async () => {
    const url = "http://127.0.0.1:12345/validate";
    const prefabs = prefabSlot({ storage: { put: async () => {} }, client: {
        async fetch(path, { body }) {
            assert.equal(path, "/api/network/forwardProxy");
            assert.deepEqual(JSON.parse(body), { url, method: "POST", contentType: "application/json",
                payload: "{}", redirect: false, timeout: 2000 });
            return Response.json({ code: 0, data: { status: 200, body: '{"error":"invalid input"}' } });
        },
    } });
    await prefabs.put(bundle);
    const { props } = prefabs.library().components.Check;
    const result = await props.safeParseAsync({ url });
    assert.equal(result.error.issues[0].message, "invalid input");
    await assert.rejects(props.safeParseAsync({ url: "http://127.0.0.1.example.org:12345/" }), /loopback/);
});
