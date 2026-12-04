import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function module(path, replacements = {}) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    let { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
    for (const [from, to] of Object.entries(replacements)) outputText = outputText.replaceAll(from, to);
    const url = `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
    return { url, exports: await import(url) };
}
const evaluator = await module("../../front/fgeneral/vault-lint.ts");
const store = (await module("./vault-lint-settings.ts", { '"../../front/fgeneral/vault-lint"': JSON.stringify(evaluator.url) })).exports;

test("config storage persists enabled, custom script and reset, and leaves state unchanged on save failure", async () => {
    let saved;
    let fail = false;
    const plugin = { loadData: async key => { assert.equal(key, "vault_lint"); return saved; },
        saveData: async (key, value) => { assert.equal(key, "vault_lint"); if (fail) return {code: -1}; saved = value; } };
    const settings = store.createVaultLintSettings(plugin);
    await settings.loaded;
    await settings.update({ enabled: false, script: 'return {status:"warn",message:doc.id}' });
    const reloaded = store.createVaultLintSettings(plugin);
    await reloaded.loaded;
    assert.deepEqual(reloaded.read(), saved);
    assert.equal(saved.enabled, false);
    await reloaded.reset();
    assert.deepEqual(saved, evaluator.exports.defaultVaultLintConfig());
    fail = true;
    await assert.rejects(reloaded.update({ enabled: false, script: "" }), /Could not save/);
    assert.deepEqual(reloaded.read(), saved);
});

test("one fetch interceptor rejects without sending, deduplicates warn per doc until ok, bypasses typing, and unloads", async t => {
    const globals = { window: globalThis.window, location: globalThis.location };
    t.after(() => { Object.assign(globalThis, globals); });
    const calls = [], messages = [];
    const original = async (input) => { calls.push(input); return new Response('{"code":0}'); };
    globalThis.window = { fetch: original };
    globalThis.location = { href: "http://localhost/", origin: "http://localhost" };
    const proposed = 'data:text/javascript,' + encodeURIComponent('export async function proposedLintDocument(route, proposal) { return { id: proposal.id, body: proposal.data, nodeType: proposal.nodeType, links: proposal.links }; }');
    const { installVaultLintInterceptor } = (await module("./vault-lint-interceptor.ts", {
        '"../../front/fgeneral/vault-lint"': JSON.stringify(evaluator.url), '"./vault-lint-document"': JSON.stringify(proposed),
    })).exports;
    let config = { enabled: true, script: 'return {status:doc.body, message:doc.id}' };
    const settings = { loaded: Promise.resolve(), read: () => config };
    const dispose = installVaultLintInterceptor(settings, (...args) => messages.push(args));
    const send = (data, id = "one", route = "/api/block/updateBlock") => window.fetch(route, { method: "POST", body: JSON.stringify({ id, data }) });
    for (const route of ["/api/block/insertBlock", "/api/block/prependBlock", "/api/block/appendBlock", "/api/block/updateBlock", "/api/attr/setBlockAttrs"]) {
        assert.equal((await (await send("reject", "one", route)).json()).code, -1);
    }
    assert.equal(calls.length, 0);
    messages.length = 0;
    await send("warn"); await send("warn"); await send("warn", "two");
    assert.deepEqual(messages, [["one", false], ["two", false]]);
    await send("ok"); await send("warn");
    assert.equal(messages.length, 3);
    await send("reject", "one", "/api/transactions");
    config = { enabled: false, script: "throw 1" };
    await send("reject");
    assert.equal(calls.length, 7);
    config = { enabled: true, script: "throw 1" };
    assert.equal((await (await send("ok")).json()).code, -1);
    const req = new Request("http://localhost/api/block/updateBlock", { method: "POST", body: JSON.stringify({ id: "one", data: "ok" }) });
    config = { enabled: true, script: 'return {status:"ok"}' };
    await window.fetch(req);
    assert.equal(req.bodyUsed, false);
    dispose();
    assert.equal(window.fetch, original);
});
