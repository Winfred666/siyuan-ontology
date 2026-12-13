import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createParser } from "@openuidev/lang-core";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";

const hooks = registerHooks({ resolve(name, context, next) {
    return next(name.startsWith(".") && !/\.\w+$/.test(name) ? name + ".ts" : name, context);
} });
const { createPrefabService } = await import("./prefab-service.ts");
const { createRefinementFetch } = await import("./refinement-fetch.ts");
hooks.deregister();

const official = readFileSync(new URL(import.meta.resolve("@openuidev/react-ui/genui-lib")), "utf8");
const entry = `/* openui://Gauge?value=5 */
import { defineComponent } from "@openuidev/react-lang";
import { schema } from "./limits";
import { view } from "./view";
const render = view(document.body);
export default defineComponent({name:"Gauge", props:schema, component:render});`;

test("the kernel uses the official library plus only committed prefab definitions, without loading renderers", async () => {
    let fail = false;
    const api = {
        storage: { list: async () => [], put: async () => { if (fail) throw Error("Write failed"); } },
        client: { async fetch(path, { body }) {
            assert.equal(path, "/api/network/forwardProxy");
            assert.deepEqual(JSON.parse(body), { url: "http://127.0.0.1:8999/validate", method: "POST", payload: { value: "bad" },
                contentType: "application/json", timeout: 2000, redirect: false });
            return Response.json({ code: 0, data: { status: 200, body: '{"error":"invalid reading"}' } });
        } },
    };
    const service = createPrefabService(api, { "Gauge.tsx": entry,
        "limits.ts": 'import {z} from "zod"; export const schema = z.object({value:z.number()});' }, official);
    await service.load();
    const first = service.library();
    const schema = first.toJSONSchema();
    assert.equal(first.root, openuiLibrary.root);
    for (const [name, definition] of Object.entries(openuiLibrary.toJSONSchema().$defs)) {
        assert.deepEqual(schema.$defs[name], definition, name);
    }
    assert.equal(first.components.Text.component, undefined);
    assert.equal((await first.components.Text.props.safeParseAsync({ value: 1 })).success, false);
    assert.equal((await first.components.Gauge.props.safeParseAsync({ value: 1 })).success, true);

    const next = `import {z} from "zod/v4";
        export const schema = z.object({value:z.string()}).superRefine(async (props, ctx) => {
            const r = await fetch("http://127.0.0.1:8999/validate", {method:"POST", body:JSON.stringify(props)});
            ctx.addIssue({code:"custom", message:(await r.json()).error});
        });`;
    fail = true;
    await assert.rejects(service.develop("limits.ts", next), /Write failed/);
    assert.equal(service.library(), first);
    fail = false;
    await service.develop("limits.ts", next);
    const current = service.library();
    assert.notEqual(current, first);
    assert.equal(current.toJSONSchema().$defs.Gauge.properties.value.type, "string");
    const { root } = createParser(current.toJSONSchema(), current.root).parse('root = Gauge("bad")');
    const result = await current.components[root.typeName].props.safeParseAsync(root.props);
    assert.equal(result.error.issues[0].message, "invalid reading");
});

test("an aliased helper re-export tracks accepted schema updates without loading unrelated views", async () => {
    const range = min => `import {z} from "zod"; export const params = z.object({value:z.number().min(${min})});`;
    const service = createPrefabService({ storage: { list: async () => [], put: async () => {} } }, {
        "Gauge.tsx": entry,
        "limits.ts": 'export {params as schema} from "./range"; export {view} from "./view";',
        "range.ts": range(1),
    }, official);
    await service.load();
    const first = service.library();
    const { root } = createParser(first.toJSONSchema(), first.root).parse("root = Gauge(5)");
    assert.deepEqual(root.props, { value: 5 });
    assert.equal((await first.components.Gauge.props.safeParseAsync(root.props)).success, true);

    await service.develop("range.ts", range(10));
    const updated = service.library();
    assert.equal(updated.toJSONSchema().$defs.Gauge.properties.value.minimum, 10);
    assert.equal((await updated.components.Gauge.props.safeParseAsync(root.props)).success, false);
});

test("refinement HTTP refuses non-loopback, oversized and redirected requests", async () => {
    let calls = 0;
    const post = { method: "POST", body: "{}" };
    const fetch = createRefinementFetch({ client: { fetch: async () => {
        calls++;
        return Response.json({ code: 0, data: { status: 307, body: "" } });
    } } });
    const local = "http://127.0.0.1:8999/validate";
    await assert.rejects(fetch("http://127.0.0.1@example.com/validate", post), /loopback/);
    await assert.rejects(fetch(local, { ...post, body: "字".repeat(30000) }), /64 KiB/);
    await assert.rejects(fetch(local, post), /redirects/);
    assert.equal(calls, 1);
});
