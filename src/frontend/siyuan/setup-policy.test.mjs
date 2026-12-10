import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const prompts = ts.transpileModule(await readFile(new URL("./setup-prompts.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const promptURL = `data:text/javascript;base64,${Buffer.from(prompts).toString("base64")}`;
const source = (await readFile(new URL("./setup-policy.ts", import.meta.url), "utf8")).replace('"./setup-prompts"', JSON.stringify(promptURL));
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
const { setupPolicyPatch, agentCapabilityNames, mcpCapabilityNames } =
    await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
const capabilities = [...new Set([...agentCapabilityNames, ...mcpCapabilityNames])].map(name =>
    ({ id: `native/backend/${name}`, source: "native", runtime: "kernel", name }));

test("native policies resolve manifest IDs, deny previous exceptions and patch no unrelated settings", () => {
    capabilities.find(item => item.name === "image").id = "native/backend/host-image";
    const previous = { default: "allow", overrides: { "plugin/old": "allow", "native/backend/block": "allow" } };
    const ai = { agent: { capabilityPolicy: previous, approvalPolicy: { default: "risk" } },
        mcp: { exposurePolicy: previous, servers: [{ id: "keep", url: "https://example.test/mcp" }] } };
    const patch = setupPolicyPatch(capabilities, ai);
    const agent = patch.ai.agent.capabilityPolicy, mcp = patch.ai.mcp.exposurePolicy;
    assert.equal(agent.default, "deny");
    assert.equal(mcp.default, "deny");
    assert.deepEqual(Object.keys(patch.ai.agent), ["capabilityPolicy"]);
    assert.deepEqual(Object.keys(patch.ai.mcp), ["exposurePolicy"]);
    for (const policy of [agent, mcp]) {
        assert.equal(policy.overrides["plugin/old"], "deny");
        assert.equal(policy.overrides["native/backend/block"], "deny");
        assert.equal(policy.overrides["native/backend/host-image"], "allow");
    }
    assert.equal(agent.overrides["native/frontend/focus_block"], "allow");
    assert.equal(agent.overrides["native/frontend/open_document"], "allow");
    assert.equal(agent.overrides["native/frontend/open_search"], "allow");
    assert.equal(mcp.overrides["native/frontend/open_search"], undefined);
    assert.equal(mcp.overrides["native/backend/mcp"], undefined);
    assert.equal(previous.overrides["plugin/old"], "allow");
    assert.throws(() => setupPolicyPatch([], ai), /No policies changed/);
});

const apiSource = ts.transpileModule((await readFile(new URL('./setup-api.ts', import.meta.url), 'utf8'))
    .replace('"./setup-policy"', JSON.stringify(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)),
{ compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText;
const { readSetupInstallation } = await import(`data:text/javascript;base64,${Buffer.from(apiSource).toString('base64')}`);

test('installation checkboxes derive only from installer verification, not saved Setup choices', async t => {
    const signal = new AbortController().signal;
    t.mock.method(globalThis, 'fetch', async (path, options) => {
        assert.equal(path, '/api/file/getFile');
        assert.equal(JSON.parse(options.body).path, '/data/storage/petal/ontology/installation.json');
        return Response.json({ code: 404 });
    });
    assert.deepEqual(await readSetupInstallation(signal), { cli: false, exec: false });
    t.mock.method(globalThis, 'fetch', async () => Response.json({ cli: true, exec: true }));
    assert.deepEqual(await readSetupInstallation(signal), { cli: true, exec: true });
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
    await assert.rejects(readSetupInstallation(signal), /installation status/);
});
