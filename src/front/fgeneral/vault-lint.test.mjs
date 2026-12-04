import assert from "node:assert/strict";
import test from "node:test";
import { defaultVaultLintConfig, evaluateVaultLint } from "./vault-lint.ts";

const doc = { id: "note", body: "A concise entity", nodeType: "entity", links: ["source"] };
const lint = changes => evaluateVaultLint(defaultVaultLintConfig(), { ...doc, ...changes });

test("default enforces exact prose bounds, counts characters, and exempts code and semantic types", () => {
    assert.equal(lint({ body: Array(50).fill("line").join("\n") }).status, "ok");
    assert.equal(lint({ body: Array(51).fill("line").join("\n") }).status, "reject");
    assert.equal(lint({ body: "x".repeat(120) }).status, "ok");
    assert.equal(lint({ body: "x".repeat(121) }).status, "reject");
    assert.equal(lint({ body: "😀".repeat(120) }).status, "ok");
    for (const nodeType of ["a2ui", "skill"]) {
        assert.equal(lint({ nodeType, body: "x".repeat(1000), links: [] }).status, "ok");
    }
    for (const fence of ["```", "~~~~"]) {
        const body = `short\n${fence}js\n${Array(80).fill("x".repeat(200)).join("\n")}\n${fence}\nshort`;
        assert.equal(lint({ body }).status, "ok");
    }
    for (const prefix of ["> ", "    ", "- "]) {
        const body = `${prefix}\`\`\`js\n${prefix}${"x".repeat(200)}\n${prefix}\`\`\``;
        assert.equal(lint({ body }).status, "ok");
    }
    assert.equal(lint({ body: "```js\n" + "x".repeat(200) }).status, "ok");
    assert.equal(lint({ body: "````js\n```\n" + "x".repeat(200) + "\n````" }).status, "ok");
});

test("unlinked warning and rejection both give distillation, deletion and atomic linking advice", () => {
    for (const result of [lint({ links: [] }), lint({ body: "x".repeat(121) })]) {
        assert.match(result.message, /custom entities\/protocols/);
        assert.match(result.message, /Delete mainstream documentation, leaving a neat link/);
        assert.match(result.message, /atomic linked notes/);
    }
    assert.equal(lint({ links: [] }).status, "warn");
});

test("trusted custom scripts receive the complete document; disabled and failing scripts behave explicitly", () => {
    const config = { enabled: true, script: 'return { status: doc.id === "note" && doc.body && doc.nodeType === "entity" && doc.links.length ? "ok" : "reject" };' };
    assert.equal(evaluateVaultLint(config, doc).status, "ok");
    assert.equal(evaluateVaultLint({ enabled: false, script: "throw 1" }, doc).status, "ok");
    for (const script of ['throw new Error("broken")', "return (", "return null", 'return {status:"invalid"}', 'return Promise.resolve({status:"ok"})']) {
        const result = evaluateVaultLint({ enabled: true, script }, doc);
        assert.equal(result.status, "reject");
        assert.match(result.message, /Lint script error/);
    }
});
