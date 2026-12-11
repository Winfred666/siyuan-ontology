import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { spawnSync } from "node:child_process";
import ts from "typescript";

const prompts = ts.transpileModule(await readFile(new URL("./setup-prompts.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const promptURL = `data:text/javascript;base64,${Buffer.from(prompts).toString("base64")}`;
const source = (await readFile(new URL("./setup-policy.ts", import.meta.url), "utf8")).replace('"./setup-prompts"', JSON.stringify(promptURL));
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
const { setupPolicyPatch, agentCapabilityNames, mcpCapabilityNames, execHandoff, cliHandoff, installerPath } =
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
const { readSetupInstallation, readSetupContext } = await import(`data:text/javascript;base64,${Buffer.from(apiSource).toString('base64')}`);

test('installation checkboxes derive only from installer verification, not saved Setup choices', async t => {
    const signal = new AbortController().signal;
    t.mock.method(globalThis, 'fetch', async (path, options) => {
        assert.equal(path, '/api/file/getFile');
        assert.equal(JSON.parse(options.body).path, '/data/storage/petal/ontology/installation.json');
        return Response.json({ code: 404 });
    });
    assert.deepEqual(await readSetupInstallation(signal), { cli: false, exec: false });
    t.mock.method(globalThis, 'fetch', async () => Response.json({ cli: true, exec: true }));
    assert.deepEqual(await readSetupInstallation(signal), { cli: true, exec: false });
    t.mock.method(globalThis, 'fetch', async () => Response.json({ cli: true, service: true }));
    assert.deepEqual(await readSetupInstallation(signal), { cli: true, exec: true });
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
    await assert.rejects(readSetupInstallation(signal), /installation status/);
});

test('OS-adaptive installer commands preserve local paths without endpoint or credential entry', () => {
    const workspace = "/notes/CEO's vault #1";
    const patch = setupPolicyPatch(capabilities, { agent: { capabilityPolicy: {} }, mcp: { exposurePolicy: {} } });
    for (const platform of ['darwin', 'linux']) {
        const command = execHandoff(workspace, platform);
        const parsed = spawnSync('sh', ['-c', 'set -- ' + command + '; printf %s "$2"'], { encoding: 'utf8' });
        assert.equal(parsed.status, 0);
        assert.equal(parsed.stdout, installerPath(workspace, platform));
        assert.equal(spawnSync('sh', ['-n'], { input: cliHandoff(workspace, patch, platform) }).status, 0);
        assert.doesNotMatch(command, /SIYUAN_TOKEN|https?:|python3|keep.*terminal/i);
    }
    const windows = String.raw`C:\Users\CEO's vault #1`;
    const command = execHandoff(windows, 'win32'), cli = cliHandoff(windows, patch, 'win32');
    assert.match(command, /^powershell.exe -NoProfile -ExecutionPolicy Bypass -File '/);
    assert.match(command, /CEO''s vault #1.*install.ps1'/);
    assert.match(cli, /\$OutputEncoding.*UTF8Encoding/);
    assert.match(cli, /'@ \| powershell.exe/);
    assert.doesNotMatch(cli, /<<|\/bin\/sh|SIYUAN_TOKEN/);
    assert.equal(installerPath(windows + "\\", 'win32'), installerPath(windows, 'win32'));
    assert.equal(spawnSync('python3', ['-c', 'import ast,sys; ast.parse(sys.stdin.read())'],
        { input: cli.split("@'\n")[1].split("\n'@")[0] }).status, 0);
});

test('workspace discovery uses native workspace info, not redacted settings paths', async t => {
    const ai = { agent: { capabilityPolicy: {} }, mcp: { exposurePolicy: {} } };
    t.mock.method(globalThis, 'fetch', async path => Response.json({ code: 0, data: {
        '/api/ai/lsCapabilities': capabilities,
        '/api/system/getConf': { conf: { ai, system: { workspaceDir: '', os: 'windows' } } },
        '/api/system/getWorkspaceInfo': { workspaceDir: '/owned/notes' },
    }[path] }));
    const context = await readSetupContext(new AbortController().signal);
    assert.equal(context.workspace, '/owned/notes');
    assert.equal(context.platform, 'win32');
    assert.deepEqual(context.patch, setupPolicyPatch(capabilities, ai));
});
