import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./setup-policy.ts", import.meta.url), "utf8");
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
    assert.ok(cliHandoff("http://127.0.0.1:62924/", patch).startsWith('# CLI/stdio MCP: inject SIYUAN_TOKEN through the host env/secret settings.\nexport SIYUAN_URL="http://127.0.0.1:62924" SIYUAN_TOKEN'));
    assert.equal(execHandoff, `# Optional /exec at http://127.0.0.1:8000/exec for FileExplorer/Git. Never auto-start from the plugin.
OKF_RUNTIME_ROUTES='{"mac":"local","aliyun":"ssh:aliyun","pop-os":"ssh:pop-os"}' pnpm run runtime:serve`);
    assert.match(cliHandoff("https://example.test/$(touch)/`echo`", patch), /\\\$\(touch\)/);
    for (const endpoint of ["file:///secret", "https://user:token@example.test", "https://example.test?token=secret", "https://example.test#secret"]) {
        assert.throws(() => cliHandoff(endpoint, patch));
    }
});

test("copied CLI block gates MCP on a successful native permission response", () => {
    const patch = setupPolicyPatch(capabilities, { agent: {}, mcp: {} });
    const code = cliHandoff("https://example.test", patch);
    const mock = `siyuan-cli() {
      printf '%s\\n' "$@" >&2
      if [ "$1" = mcp ]; then printf 'MCP started'; else printf '%s' "$SETUP_TEST_RESPONSE"; fi
    }
`;
    for (const [response, token, starts] of [
        [{ status: 200, body: { code: 0 } }, "unit-test-secret", true],
        [{ status: 200, body: { code: -1 } }, "unit-test-secret", false],
        [{ status: 403, body: { code: -1 } }, "unit-test-secret", false],
        [{ status: 200, body: { code: 0 } }, "", false],
    ]) {
        const result = spawnSync("bash", ["-c", mock + code], { encoding: "utf8",
            env: { ...process.env, SIYUAN_TOKEN: token, SETUP_TEST_RESPONSE: JSON.stringify(response) } });
        assert.equal(result.status === 0, starts, result.stderr);
        assert.equal(result.stdout, starts ? "MCP started" : "");
        if (token) assert.ok(result.stderr.includes(JSON.stringify(patch)));
        else assert.ok(!result.stderr.includes("/api/setting/patch"));
        assert.ok(!code.includes("unit-test-secret"));
    }
});
