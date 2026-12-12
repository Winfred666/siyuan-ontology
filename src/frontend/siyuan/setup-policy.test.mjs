import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { spawnSync } from "node:child_process";
import ts from "typescript";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText).toString("base64")}`;
const promptURL = moduleURL((await readFile(new URL("./setup-prompts.ts", import.meta.url), "utf8"))
    .replace('"@openuidev/react-ui/genui-lib"', JSON.stringify(import.meta.resolve("@openuidev/react-ui/genui-lib"))));
const policyURL = moduleURL(await readFile(new URL("./setup-policy.ts", import.meta.url), "utf8"));
const { instructionMarker, siyuanInstructions, setupInstructions, agentHandoff } = await import(promptURL);
const { setupPolicyPatch, execHandoff, installerPath } = await import(policyURL);
const apiURL = moduleURL((await readFile(new URL("./setup-api.ts", import.meta.url), "utf8"))
    .replace('"./setup-policy"', JSON.stringify(policyURL)).replace('"./setup-prompts"', JSON.stringify(promptURL)));
const { readSetupContext, readSetupInstallation, configureSetupAgents } = await import(apiURL);
const contract = { endpoint: "/mcp", capabilities: [{ id: "plugin/backend/ontology/note_write", name: "note_write" }],
    requiredNativeDeny: ["native/backend/block"] };

test("published policy overrides both scopes without replacing unrelated choices, defaults or servers", () => {
    const previous = { default: "allow", overrides: { "plugin/keep": "allow", "native/frontend/open_search": "deny", "native/backend/search": "deny", "native/backend/block": "allow" } };
    const ai = { agent: { capabilityPolicy: previous, approvalPolicy: { default: "risk" } },
        mcp: { exposurePolicy: previous, servers: [{ id: "keep", url: "https://example.test/mcp" }] } };
    const patch = setupPolicyPatch(contract, ai);
    assert.deepEqual(Object.keys(patch.ai.agent), ["capabilityPolicy"]);
    assert.deepEqual(Object.keys(patch.ai.mcp), ["exposurePolicy"]);
    for (const policy of [patch.ai.agent.capabilityPolicy, patch.ai.mcp.exposurePolicy]) {
        assert.equal(policy.default, "allow");
        assert.equal(policy.overrides["plugin/keep"], "allow");
        assert.equal(policy.overrides["native/frontend/open_search"], "deny");
        assert.equal(policy.overrides["native/backend/search"], "deny");
        assert.equal(policy.overrides[contract.capabilities[0].id], "allow");
        assert.equal(policy.overrides[contract.requiredNativeDeny[0]], "deny");
    }
    assert.equal(previous.overrides["native/backend/block"], "allow");
});

test("only the owned paragraph changes, once, with the exact shared prompt", () => {
    const user = "User instructions.\nKeep this line.\n\nAnother paragraph.\n";
    const old = `${instructionMarker}\nOld guidance.\nOld continuation.`;
    const expected = `${instructionMarker}\n${siyuanInstructions}\n\n${user}`;
    const signatures = siyuanInstructions.split("\n").at(-1).split("; ");
    assert.deepEqual(signatures.map(signature => signature.split("(")[0]), Object.keys(openuiLibrary.components));
    assert.ok(signatures.includes("Button(label, action, variant, type, size)"));
    assert.equal(setupInstructions(`${user}\n\n${old}`), `${user}\n\n${instructionMarker}\n${siyuanInstructions}`);
    assert.equal(setupInstructions(`${old}\n\n${user}\n\n${old}`), expected);
    assert.equal(setupInstructions(expected), expected);
    assert.match(agentHandoff("http://localhost:1234/mcp"), /real conversation\/issue URI as agent_uri for mutations/);
    assert.ok(agentHandoff("http://localhost:1234/mcp").endsWith(`${instructionMarker}\n${siyuanInstructions}`));
    assert.match(agentHandoff("http://localhost:1234/mcp"), /Streamable HTTP and Authorization: Token <existing SiYuan API token>/);
});

test("Apply and rerun read fresh native settings and instructions without adding an MCP server", async t => {
    const oldWindow = globalThis.window;
    globalThis.window = { location: { origin: "http://localhost:1234" } };
    t.after(() => { globalThis.window = oldWindow; });
    const ai = { providers: [{ id: "keep" }], agent: { temperature: 0.5, capabilityPolicy: { default: "deny", overrides: { "plugin/keep": "allow" } } },
        mcp: { exposurePolicy: { default: "allow", overrides: {} }, servers: [{ id: "keep", headers: { private: "unchanged" } }] } };
    let instructions = { content: "My prompt", revision: "first" }, reads = 0, writes = 0;
    t.mock.method(globalThis, "fetch", async (path, options) => {
        assert.equal(options.credentials, "same-origin");
        if (path === "/plugin/private/ontology/agent/capabilities") return Response.json(contract);
        const data = JSON.parse(options.body);
        if (path === "/api/system/getConf") { reads++; return Response.json({ code: 0, data: { conf: { ai, system: { os: "windows" } } } }); }
        if (path === "/api/system/getWorkspaceInfo") return Response.json({ code: 0, data: { workspaceDir: "C:/owned/notes" } });
        if (path === "/api/ai/agent/getInstructions") return Response.json({ code: 0, data: instructions });
        if (path === "/api/ai/agent/setInstructions") {
            assert.equal(data.revision, instructions.revision); writes++;
            instructions = { content: data.content, revision: "next" };
        } else if (path === "/api/setting/patch") {
            assert.deepEqual(Object.keys(data.ai.mcp), ["exposurePolicy"]);
            ai.agent.capabilityPolicy = data.ai.agent.capabilityPolicy;
            ai.mcp.exposurePolicy = data.ai.mcp.exposurePolicy;
        } else assert.fail(path);
        return Response.json({ code: 0, data: null });
    });
    const context = await configureSetupAgents(new AbortController().signal);
    assert.equal(context.platform, "win32");
    assert.equal(context.endpoint, "http://localhost:1234/mcp");
    ai.agent.capabilityPolicy.overrides["plugin/added-between-runs"] = "deny";
    instructions.content += "\n\nNew user paragraph.";
    await configureSetupAgents(new AbortController().signal);
    assert.equal(reads, 2);
    assert.equal(writes, 1);
    assert.equal(instructions.content, `${instructionMarker}\n${siyuanInstructions}\n\nMy prompt\n\nNew user paragraph.`);
    assert.equal(ai.agent.capabilityPolicy.overrides["plugin/added-between-runs"], "deny");
    assert.deepEqual(ai.mcp.servers, [{ id: "keep", headers: { private: "unchanged" } }]);
    const signal = new AbortController().signal;
    assert.equal((await readSetupContext(signal)).applied, true);
    ai.mcp.exposurePolicy.overrides["native/backend/block"] = "allow";
    assert.equal((await readSetupContext(signal)).applied, false);
    assert.equal(ai.agent.temperature, 0.5);
    assert.deepEqual(ai.providers, [{ id: "keep" }]);
});

test("execution status derives only from verified service installation", async t => {
    const signal = new AbortController().signal;
    t.mock.method(globalThis, "fetch", async (path, options) => {
        assert.equal(path, "/api/file/getFile");
        assert.equal(JSON.parse(options.body).path, "/data/storage/petal/ontology/installation.json");
        return Response.json({ code: 404 });
    });
    assert.deepEqual(await readSetupInstallation(signal), { exec: false });
    t.mock.method(globalThis, "fetch", async () => Response.json({ service: true }));
    assert.deepEqual(await readSetupInstallation(signal), { exec: true });
    t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
    await assert.rejects(readSetupInstallation(signal), /installation status/);
});

test("install/reinstall and stop use the shipped installer and local.py service interface on each OS", () => {
    const workspace = "/notes/CEO's vault #1";
    for (const platform of ["darwin", "linux"]) {
        const command = execHandoff(workspace, platform);
        const stop = execHandoff(workspace, platform, "stop");
        const parse = cmd => spawnSync("sh", ["-c", "set -- " + cmd + "; printf '%s\\n' \"$@\""], { encoding: "utf8" });
        assert.equal(parse(command).status, 0);
        assert.equal(parse(command).stdout, `sh\n${installerPath(workspace, platform)}\n`);
        assert.equal(parse(stop).stdout, `sh\n${installerPath(workspace, platform)}\n${process.env.HOME}/.local/share/siyuan-cli/runtime/local.py\nservice\nstop\n`);
        assert.doesNotMatch(stop, /bin[\\/]siyuan-cli|SIYUAN_TOKEN|https?:|python3/i);
    }
    const windows = String.raw`C:\Users\CEO's vault #1`;
    assert.match(execHandoff(windows, "win32"), /^powershell.exe -NoProfile -ExecutionPolicy Bypass -File '.*CEO''s vault #1.*install.ps1'$/);
    assert.ok(execHandoff(windows, "win32", "stop").endsWith('local.py" service stop'));
    assert.equal(installerPath(windows + "\\", "win32"), installerPath(windows, "win32"));
});
