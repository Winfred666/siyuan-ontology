import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function module(name) {
    const source = await readFile(new URL(`./${name}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
    });
    return import(`data:text/javascript;base64,${Buffer.from(outputText.replaceAll('"./node-state"', JSON.stringify(new URL("./node-state.ts", import.meta.url).href))).toString("base64")}`);
}

test("custom-ontology-type reads and writes only native attributes", async t => {
    const { readNodeMetadata, writeNodeType } = await module("node-type");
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
    const host = (await module("host-capabilities")).createHostCapabilities("test-plugin", () => {});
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

test("one command action forwards only shared fields without configured defaults", async t => {
    const notifications = [];
    const host = (await module("host-capabilities")).createHostCapabilities("test-plugin", message => notifications.push(message));
    assert.ok(Object.isFrozen(host));
    assert.deepEqual(Object.keys(host).sort(), ["exec", "getNodeState", "openPath", "readDir", "readDocument", "setNodeState"]);
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const calls = [];
    let config = { endpoint: "http://127.0.0.1:8197/exec", runtime: "mac", cwd: "/configured" };
    let result = { stdout: "out", stderr: "err", exit_code: 7 };
    let status = 200;
    globalThis.fetch = async (route, options) => {
        if (route === "/plugin/private/test-plugin/command/config") {
            assert.equal(options.cache, "no-store");
            return new Response(JSON.stringify(config));
        }
        assert.equal(route, config.endpoint);
        assert.equal(options.method, "POST");
        calls.push(JSON.parse(options.body));
        return new Response(JSON.stringify(result), { status });
    };
    assert.deepEqual(await host.exec({ argv: ["git", "diff", "--", "a file"], ignored: "not forwarded" }), { stdout: "out", stderr: "err", exit_code: 7 });
    config = { ...config, runtime: "aliyun" };
    await host.exec({ runtime: "aliyun", cwd: "/", argv: ["fleet-stats", "status", "mac", "-n", "24"], stdin: "input", stream: false });
    config = { endpoint: config.endpoint, runtime: "", cwd: "" };
    await host.exec({ runtime: "", argv: ["pwd"] });
    assert.deepEqual(calls, [
        { argv: ["git", "diff", "--", "a file"] },
        { runtime: "aliyun", cwd: "/", argv: ["fleet-stats", "status", "mac", "-n", "24"], stdin: "input", stream: false },
        { runtime: "", argv: ["pwd"] },
    ]);
    status = 501;
    result = { error: "unknown runtime" };
    await assert.rejects(host.exec({ argv: ["git"] }), /unknown runtime/);
    assert.deepEqual(notifications, []);
    config = { endpoint: "", runtime: "", cwd: "" };
    await assert.rejects(host.exec({ argv: ["git"] }), /Execution engine is not configured/);
    assert.deepEqual(notifications, ["Execution engine is not configured."]);
});


test("engine transport errors notify without relabeling command and runtime failures", async t => {
    const notifications = [];
    const host = (await module("host-capabilities")).createHostCapabilities("test-plugin", message => notifications.push(message));
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const config = { endpoint: "http://127.0.0.1:8197/exec", runtime: "mac", cwd: "/" };
    const cause = new TypeError("fetch failed");
    globalThis.fetch = async route => {
        if (route.endsWith("/command/config")) return new Response(JSON.stringify(config));
        throw cause;
    };
    await assert.rejects(host.exec({ argv: ["git"] }), error => error.message === "Execution engine is unavailable." && error.cause === cause);
    globalThis.fetch = async () => { throw cause; };
    await assert.rejects(host.exec({ argv: ["git"] }), /Execution engine is unavailable/);
    globalThis.fetch = async () => new Response("", { status: 503 });
    await assert.rejects(host.exec({ argv: ["git"] }), /Execution engine configuration is unavailable/);
    assert.deepEqual(notifications, ["Execution engine is unavailable.", "Execution engine is unavailable.",
        "Execution engine configuration is unavailable (HTTP 503)."]);
    notifications.length = 0;
    for (const [status, error] of [[404, "file not found"], [501, "ssh transport unavailable"], [504, "command exceeded 60 seconds"]]) {
        globalThis.fetch = async route => new Response(JSON.stringify(route.endsWith("/command/config") ? config : { error }),
            { status: route.endsWith("/command/config") ? 200 : status });
        await assert.rejects(host.exec({ argv: ["git"] }), { message: error });
    }
    assert.deepEqual(notifications, []);
});

test("SSE preserves decoded events across UTF-8 chunks and releases the reader", async t => {
    const notifications = [];
    const { createCommandAction } = await module("host-capabilities");
    const exec = createCommandAction("test-plugin", message => notifications.push(message));
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const expected = [{ type: "stdout", text: "héllo\n" }, { type: "stderr", text: "warning" }, { type: "exit", exit_code: 9 }];
    const bytes = new TextEncoder().encode(": ready\r\n\r\n" + expected.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(""));
    let cancelled = 0;
    globalThis.fetch = async (route, options) => {
        if (route.endsWith("/command/config")) return Response.json({ endpoint: "http://localhost/exec" });
        assert.deepEqual(JSON.parse(options.body), { argv: ["tool"], stdin: "hi", stream: true });
        let offset = 0;
        return new Response(new ReadableStream({
            pull(controller) { controller.enqueue(bytes.slice(offset, ++offset)); },
            cancel() { cancelled++; },
        }));
    };
    assert.deepEqual(await Array.fromAsync(await exec({ argv: ["tool"], stdin: "hi", stream: true })), expected);
    assert.equal(cancelled, 1);
    assert.deepEqual(notifications, []);
});

test("streamed runtime errors stay events, interrupted streams reject and notify, early consumers cancel", async t => {
    const notifications = [];
    const host = (await module("host-capabilities")).createHostCapabilities("test-plugin", message => notifications.push(message));
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    let body = () => new Response('data: {"type":"error","error":"runtime failed"}\n\n');
    globalThis.fetch = async route => route.endsWith("/command/config") ? Response.json({ endpoint: "http://localhost/exec" }) : body();
    const action = { argv: ["tool"], stream: true };
    assert.deepEqual(await Array.fromAsync(await host.exec(action)), [{ type: "error", error: "runtime failed" }]);
    assert.deepEqual(notifications, []);
    const cause = new TypeError("connection lost");
    body = () => new Response(new ReadableStream({ start(controller) { controller.error(cause); } }));
    await assert.rejects(Array.fromAsync(await host.exec(action)), error => error.cause === cause);
    body = () => new Response('data: {"type":"stdout","text":"partial"}\n\n');
    await assert.rejects(Array.fromAsync(await host.exec(action)), /ended before a result/);
    assert.deepEqual(notifications, ["Execution engine is unavailable.", "Execution engine stream ended before a result."]);
    let cancelled = false;
    body = () => new Response(new ReadableStream({
        start(controller) { controller.enqueue(new TextEncoder().encode('data: {"type":"stdout","text":"first"}\n\n')); },
        cancel() { cancelled = true; },
    }));
    for await (const event of await host.exec(action)) { assert.equal(event.text, "first"); break; }
    assert.equal(cancelled, true);
    assert.equal(notifications.length, 2);
});
