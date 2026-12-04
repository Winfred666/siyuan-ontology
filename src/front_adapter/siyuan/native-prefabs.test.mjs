import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function module(name) {
    const source = await readFile(new URL(`./${name}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
    });
    return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}

test("custom-type reads and writes only native attributes", async t => {
    const { readNodeType, writeNodeType } = await module("node-type");
    const calls = [];
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    globalThis.fetch = async (route, options) => {
        calls.push([route, JSON.parse(options.body)]);
        return new Response(JSON.stringify({ code: 0, data: { "custom-type": "project" } }));
    };
    assert.equal(await readNodeType("20261203042339-qq2264v"), "project");
    await writeNodeType("20261203042339-qq2264v", " person ");
    await writeNodeType("20261203042339-qq2264v", "");
    assert.deepEqual(calls, [
        ["/api/attr/getBlockAttrs", { id: "20261203042339-qq2264v" }],
        ["/api/attr/setBlockAttrs", { id: "20261203042339-qq2264v", attrs: { "custom-type": "person" } }],
        ["/api/attr/setBlockAttrs", { id: "20261203042339-qq2264v", attrs: { "custom-type": "" } }],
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

test("commands use the configured companion runtime, preserve argv and expose backend errors", async t => {
    const notifications = [];
    const host = (await module("host-capabilities")).createHostCapabilities("test-plugin", message => notifications.push(message));
    assert.ok(Object.isFrozen(host));
    assert.deepEqual(Object.keys(host).sort(), ["exec", "openPath", "readDir", "readDocument"]);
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
    assert.deepEqual(await host.exec("git", ["diff", "--", "a file"]), { stdout: "out", stderr: "err", exitCode: 7 });
    config = { ...config, runtime: "aliyun" };
    await host.exec("fleet-stats", ["status", "mac", "-n", "24"], { cwd: "/" });
    assert.deepEqual(calls, [
        { runtime: "mac", cwd: "/configured", argv: ["git", "diff", "--", "a file"] },
        { runtime: "aliyun", cwd: "/", argv: ["fleet-stats", "status", "mac", "-n", "24"] },
    ]);
    status = 501;
    result = { error: "unknown runtime" };
    await assert.rejects(host.exec("git", []), /unknown runtime/);
    assert.deepEqual(notifications, []);
    config = { endpoint: "", runtime: "", cwd: "" };
    await assert.rejects(host.exec("git", []), /Execution engine is not configured/);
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
    await assert.rejects(host.exec("git", []), error => error.message === "Execution engine is unavailable." && error.cause === cause);
    globalThis.fetch = async () => { throw cause; };
    await assert.rejects(host.exec("git", []), /Execution engine is unavailable/);
    globalThis.fetch = async () => new Response("", { status: 503 });
    await assert.rejects(host.exec("git", []), /Execution engine configuration is unavailable/);
    assert.deepEqual(notifications, ["Execution engine is unavailable.", "Execution engine is unavailable.",
        "Execution engine configuration is unavailable (HTTP 503)."]);
    notifications.length = 0;
    for (const [status, error] of [[404, "file not found"], [501, "ssh transport unavailable"], [504, "command exceeded 60 seconds"]]) {
        globalThis.fetch = async route => new Response(JSON.stringify(route.endsWith("/command/config") ? config : { error }),
            { status: route.endsWith("/command/config") ? 200 : status });
        await assert.rejects(host.exec("git", []), { message: error });
    }
    assert.deepEqual(notifications, []);
});
