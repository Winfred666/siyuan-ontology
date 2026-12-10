import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const prompts = ts.transpileModule(await readFile(new URL("./setup-prompts.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const promptURL = `data:text/javascript;base64,${Buffer.from(prompts).toString("base64")}`;
const source = (await readFile(new URL("./setup-policy.ts", import.meta.url), "utf8")).replace('"./setup-prompts"', JSON.stringify(promptURL));
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
const { setupPolicyPatch, cliHandoff, execHandoff, agentCapabilityNames, mcpCapabilityNames } =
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

test("handoff blocks match the shipped launcher and never interpolate a token", () => {
    const patch = setupPolicyPatch(capabilities, { agent: {}, mcp: {} });
    assert.ok(cliHandoff("http://127.0.0.1:62924/", patch).includes('export SIYUAN_URL="http://127.0.0.1:62924" SIYUAN_TOKEN'));
    assert.equal(execHandoff, `# Optional /exec at http://127.0.0.1:8000/exec for FileExplorer/Git. Never auto-start from the plugin.
OKF_RUNTIME_ROUTES='{"mac":"local","aliyun":"ssh:aliyun","pop-os":"ssh:pop-os"}' pnpm run runtime:serve`);
    assert.match(cliHandoff("https://example.test/$(touch)/`echo`", patch), /\\\$\(touch\)/);
    for (const endpoint of ["file:///secret", "https://user:token@example.test", "https://example.test?token=secret", "https://example.test#secret"]) {
        assert.throws(() => cliHandoff(endpoint, patch));
    }
});
