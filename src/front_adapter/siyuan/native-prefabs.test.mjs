import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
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

test("host target reads the first JSON fence, not the code block subtype", async t => {
    const { readHostTarget } = await module("host-command");
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 0, data: [
        { subtype: "", content: "ignored", markdown: "```text\nignored\n```" },
        { subtype: "", content: '{"cwd":"/tmp/disposable"}\n', markdown: '```json\n{"cwd":"/tmp/disposable"}\n```' },
        { subtype: "", content: '{"cwd":"/not-selected"}', markdown: '```json\n{"cwd":"/not-selected"}\n```' },
    ] }));
    assert.deepEqual(await readHostTarget("20261203042339-qq2264v"), { cwd: "/tmp/disposable" });
    await assert.rejects(readHostTarget("view-only"), /native document ID/);
});

test("desktop commands execute real argv and browser use is explicitly unsupported", async t => {
    const { hostCommand } = await module("host-command");
    const original = globalThis.window;
    t.after(() => {
        if (original === undefined) delete globalThis.window;
        else globalThis.window = original;
    });
    globalThis.window = {};
    await assert.rejects(hostCommand("git", ["--version"], "/"), /desktop app/);
    globalThis.window = { require: createRequire(import.meta.url) };
    assert.match(await hostCommand("git", ["--version"], "/"), /^git version /);
    await assert.rejects(hostCommand("r764-missing-executable", [], "/"), /ENOENT/);
});
