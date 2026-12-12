import assert from "node:assert/strict";
import test from "node:test";
import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { createHttpProvider, http } from "./openui-http.ts";

globalThis.location = new URL("http://localhost:9000");

test("blank selections skip I/O and unsupported destinations and native writes fail closed", async t => {
    const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected request"));
    assert.equal(await http({ url: "" }), "");
    for (const url of ["//localhost:9000/x", "/\\other", "file:///x", "http://localhost.evil:80",
        "http://localhost:80@evil", "http://127.0.0.10:80", "http://localhost", "https://user:pass@host"]) {
        await assert.rejects(http({ url }), /Unsupported HTTP URL/);
    }
    for (const url of ["/api/block/updateBlock", "http://localhost:3000", "https://example.org/api/query/sql"]) {
        for (const method of ["POST", "PUT", "DELETE"]) {
            await assert.rejects(http({ url, method, body: { stmt: "SELECT 1" } }), /read-only/);
        }
    }
    assert.equal(fetch.mock.callCount(), 0);
});

test("SQL forces readonly for object and serialized bodies and rejects kernel errors", async t => {
    const url = "/api/query/sql";
    const result = { code: 0, data: [1] };
    const fetch = t.mock.method(globalThis, "fetch", () => Response.json(result));
    const stmt = "SELECT 1";
    for (const body of [{ stmt }, JSON.stringify({ stmt, mode: "other" })]) {
        assert.deepEqual(await http({ url, method: "POST", body }), result);
        const [target, options] = fetch.mock.calls.at(-1).arguments;
        assert.equal(target.href, "http://localhost:9000/api/query/sql");
        assert.equal(options.method, "POST");
        assert.deepEqual(JSON.parse(options.body), { stmt, mode: "readonly" });
    }
    fetch.mock.mockImplementation(() => Response.json({ code: -1, msg: "invalid statement" }));
    await assert.rejects(http({ url, method: "POST", body: { stmt } }), /invalid statement/);
});

test("direct source text and proxy JSON decode without service wrappers", async t => {
    const fetch = t.mock.method(globalThis, "fetch", () => new Response("export default Text"));
    assert.equal(await http({ url: "/source" }), "export default Text");
    fetch.mock.mockImplementation(() => Response.json({ code: 0, data: { status: 200, body: "false" } }));
    const url = "http://127.0.0.1:3001/item";
    assert.equal(await http({ url, headers: { "X-Test": "ok" } }), false);
    const [path, options] = fetch.mock.calls[1].arguments;
    assert.equal(path, "/api/network/forwardProxy");
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body), { url, method: "GET", headers: [{ "x-test": "ok" }], contentType: null, redirect: false });
});

test("errors reach Renderer rather than becoming query values", async t => {
    const url = "https://example.org/";
    const fetch = t.mock.method(globalThis, "fetch", () => new Response(null, { status: 503 }));
    await assert.rejects(http({ url: "/source" }), /503/);
    await assert.rejects(http({ url }), /503/);
    fetch.mock.mockImplementation(() => Response.json({ code: -1, msg: "proxy failed" }));
    await assert.rejects(http({ url }), /proxy failed/);
    fetch.mock.mockImplementation(() => Response.json({ code: 0, data: { status: 418 } }));
    await assert.rejects(http({ url }), /418/);
    fetch.mock.mockImplementation(() => Promise.reject(new Error("offline")));
    await assert.rejects(http({ url }), /offline/);
});

const library = createLibrary({ root: "Text", components: [defineComponent({
    name: "Text", props: z.object({ text: z.string() }), component: () => null,
})] });
const toolsForSource = createHttpProvider(library);
const mutation = 'root = Text("ok")\nsend = Mutation("http_write", {})';
const forbidden = mutation + '\nauto = Query("http_write", {})';

test("the parser withholds writes for unsafe queries, incomplete, erroneous or framed input", () => {
    const read = toolsForSource(forbidden);
    assert.deepEqual(Object.keys(read), ["http"]);
    for (const source of [mutation + '\nx = Query($tool, {})', mutation + '\nx = Query("http", {',
        'root = Unknown("bad")', ']]>openui:content\n' + mutation + '\n]]>openui:end']) {
        assert.equal(toolsForSource(source), read);
    }
    const write = toolsForSource(mutation);
    assert.deepEqual(Object.keys(write), ["http", "http_write"]);
    assert.equal(toolsForSource(mutation + '\nx = Query("http", {})'), write);
});
