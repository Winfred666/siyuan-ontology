import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { spawnSync } from "node:child_process";
import ts from "typescript";

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText).toString("base64")}`;
const promptURL = moduleURL(await readFile(new URL("./setup-prompts.ts", import.meta.url), "utf8"));
const policyURL = moduleURL(await readFile(new URL("./setup-policy.ts", import.meta.url), "utf8"));
const { instructionMarker, siyuanInstructions, setupInstructions, agentHandoff, prefabHandoff } = await import(promptURL);
const { setupPolicyPatch, execHandoff, installerPath } = await import(policyURL);
const apiURL = moduleURL((await readFile(new URL("./setup-api.ts", import.meta.url), "utf8"))
    .replace('"./setup-policy"', JSON.stringify(policyURL)).replace('"./setup-prompts"', JSON.stringify(promptURL)));
const { readSetupContext, readSetupInstallation, configureSetupAgents } = await import(apiURL);
test("prefab command treats the new folder literally and deploys only once to the current host", async t => {
    const cwd = await mkdtemp(join(tmpdir(), "prefab-"));
    t.after(() => rm(cwd, { recursive: true }));
    const folder = "-CEO's $(printf expanded) #1";
    const command = prefabHandoff("https://example.test:7443", folder);
    assert.ok(command.includes("github.com/Winfred666/siyuan-ontology/"));
    assert.ok(command.includes("templates/prefab-starter"));
    assert.doesNotMatch(command, /token|authorization|git clone|pnpm (run )?build/i);
    const run = () => spawnSync("bash", ["-c", `
        curl() { :; }
        tar() { :; }
        pnpm() { echo "$*"; if [ "$1" = run ]; then echo "$PREFAB_BASE_URL" "$PREFAB_SOURCE_URI"; fi; }
        ${command}
    `], { cwd, encoding: "utf8" });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const uri = pathToFileURL(await realpath(join(cwd, folder))).href;
    assert.equal(first.stdout, `install\nrun deploy\nhttps://example.test:7443/plugin/private/ontology ${uri}\n`);
    const repeat = run();
    assert.notEqual(repeat.status, 0);
    assert.equal(repeat.stdout, "");
});

const writer = { id: "plugin/backend/ontology/write_batch", name: "plugin__ontology__write_batch__abc123" };
const contract = { endpoint: "/mcp", capabilities: [writer],
    manualReview: ["plugin/frontend/ontology/accept_pending", "plugin/frontend/ontology/reject_pending"],
    policy: { overrides: { [writer.id]: "allow", "native/backend/block": "deny", "native/backend/document": "deny" } } };

test("Setup applies only the contract overrides and reserves Pending decisions for the user", () => {
    const shared = { [writer.id]: "allow", "native/backend/block": "deny", "native/backend/document": "deny" };
    assert.deepEqual(setupPolicyPatch(contract), { ai: {
        agent: { capabilityPolicy: { overrides: { ...shared,
            "plugin/frontend/ontology/accept_pending": "deny", "plugin/frontend/ontology/reject_pending": "deny" } } },
        mcp: { exposurePolicy: { overrides: shared } },
    } });
});

test("only the owned paragraph changes, once, with the exact shared prompt", () => {
    const user = "User instructions.\nKeep this line.\n\nAnother paragraph.\n";
    const old = `${instructionMarker}\nOld guidance.\nOld continuation.`;
    const expected = `${instructionMarker}\n${siyuanInstructions}\n\n${user}`;
    assert.equal(setupInstructions(`${user}\n\n${old}`), `${user}\n\n${instructionMarker}\n${siyuanInstructions}`);
    assert.equal(setupInstructions(`${old}\n\n${user}\n\n${old}`), expected);
    assert.equal(setupInstructions(expected), expected);
    assert.match(siyuanInstructions, /sql\.query.*export\.md/);
    assert.match(siyuanInstructions, /native tag.*asset\.create_html.*history\.rollback.*explicit restore/);
    assert.match(siyuanInstructions, /write_batch.*one edit.*one batch per logical change.*agent_uri.*batch_id.*same reason/);
    assert.match(siyuanInstructions, /each result.*user in Pending.*immediately/);
    assert.match(agentHandoff("http://localhost:1234/mcp"), /real conversation\/issue URI as agent_uri for mutations/);
    assert.ok(agentHandoff("http://localhost:1234/mcp").endsWith(`${instructionMarker}\n${siyuanInstructions}`));
    assert.match(agentHandoff("http://localhost:1234/mcp"), /Streamable HTTP and Authorization: Token <existing SiYuan API token>/);
});

test("Apply and rerun read fresh native settings and instructions without adding an MCP server", async t => {
    const oldWindow = globalThis.window;
    globalThis.window = { location: { origin: "http://localhost:1234" } };
    t.after(() => { globalThis.window = oldWindow; });
    const ai = { providers: [{ id: "keep" }], agent: { temperature: 0.5, capabilityPolicy: { default: "deny", overrides: { "plugin/keep": "allow" } } },
        mcp: { exposurePolicy: { default: "allow", overrides: { "native/backend/history": "deny", "native/backend/tag": "deny" } }, servers: [{ id: "keep", headers: { private: "unchanged" } }] } };
    let instructions = { content: "My prompt", revision: "first" }, reads = 0, writes = 0;
    let capabilities = contract.capabilities;
    t.mock.method(globalThis, "fetch", async (path, options) => {
        assert.equal(options.credentials, "same-origin");
        if (path === "/plugin/private/ontology/agent/capabilities") return Response.json({ ...contract, capabilities });
        const data = JSON.parse(options.body);
        if (path === "/api/system/getConf") { reads++; return Response.json({ code: 0, data: { conf: { ai, system: { os: "windows" } } } }); }
        if (path === "/api/system/getWorkspaceInfo") return Response.json({ code: 0, data: { workspaceDir: "C:/owned/notes" } });
        if (path === "/api/ai/agent/getInstructions") return Response.json({ code: 0, data: instructions });
        if (path === "/api/ai/agent/setInstructions") {
            assert.equal(data.revision, instructions.revision); writes++;
            instructions = { content: data.content, revision: "next" };
        } else if (path === "/api/setting/patch") {
            assert.deepEqual(Object.keys(data.ai.mcp), ["exposurePolicy"]);
            Object.assign(ai.agent.capabilityPolicy.overrides, data.ai.agent.capabilityPolicy.overrides);
            Object.assign(ai.mcp.exposurePolicy.overrides, data.ai.mcp.exposurePolicy.overrides);
        } else assert.fail(path);
        return Response.json({ code: 0, data: null });
    });
    const signal = new AbortController().signal;
    const context = await configureSetupAgents(signal);
    assert.equal(context.platform, "win32");
    assert.equal(context.endpoint, "http://localhost:1234/mcp");
    assert.equal(context.noteWriter, "write_batch");
    assert.equal(context.applied, true);
    for (const policy of [ai.agent.capabilityPolicy, ai.mcp.exposurePolicy]) {
        assert.equal(policy.overrides[contract.capabilities[0].id], "allow");
        assert.equal(policy.overrides["native/backend/block"], "deny");
    }
    assert.equal(ai.mcp.exposurePolicy.overrides["native/backend/history"], "deny");
    ai.mcp.exposurePolicy.overrides["native/backend/history"] = "allow";
    ai.agent.capabilityPolicy.overrides["plugin/added-between-runs"] = "deny";
    ai.agent.capabilityPolicy.overrides["native/backend/sql"] = "deny";
    ai.mcp.exposurePolicy.overrides["native/backend/skill"] = "deny";
    instructions.content += "\n\nNew user paragraph.";
    await configureSetupAgents(signal);
    assert.equal(reads, 4);
    assert.equal(writes, 1);
    assert.equal(ai.agent.capabilityPolicy.overrides["native/backend/sql"], "deny");
    assert.equal(ai.mcp.exposurePolicy.overrides["native/backend/skill"], "deny");
    assert.equal(ai.mcp.exposurePolicy.overrides["native/backend/history"], "allow");
    assert.equal(ai.mcp.exposurePolicy.overrides["native/backend/tag"], "deny");
    assert.equal(instructions.content, `${instructionMarker}\n${siyuanInstructions}\n\nMy prompt\n\nNew user paragraph.`);
    assert.equal(ai.agent.capabilityPolicy.overrides["plugin/added-between-runs"], "deny");
    assert.deepEqual(ai.mcp.servers, [{ id: "keep", headers: { private: "unchanged" } }]);
    assert.equal((await readSetupContext(signal)).applied, true);
    ai.mcp.exposurePolicy.overrides["native/backend/block"] = "allow";
    assert.equal((await readSetupContext(signal)).applied, false);
    ai.mcp.exposurePolicy.overrides["native/backend/block"] = "deny";
    delete ai.agent.capabilityPolicy.overrides[contract.capabilities[0].id];
    assert.equal((await readSetupContext(signal)).applied, false);
    capabilities = [{ id: "plugin/live/guarded_write", name: "plugin__ontology__guarded_write__def456" }];
    assert.equal((await readSetupContext(signal)).noteWriter, undefined);
    ai.agent.capabilityPolicy.overrides[writer.id] = "allow";
    capabilities = [];
    assert.equal((await readSetupContext(signal)).applied, false);
    await assert.rejects(configureSetupAgents(signal), /write_batch/);
    assert.equal((await readSetupContext(signal)).noteWriter, undefined);
    assert.equal(ai.agent.capabilityPolicy.default, "deny");
    assert.equal(ai.mcp.exposurePolicy.default, "allow");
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
    const windows = String.raw`C:\Workspaces\CEO's vault #1`;
    assert.match(execHandoff(windows, "win32"), /^powershell.exe -NoProfile -ExecutionPolicy Bypass -File '.*CEO''s vault #1.*install.ps1'$/);
    assert.ok(execHandoff(windows, "win32", "stop").endsWith('local.py" service stop'));
    assert.equal(installerPath(windows + "\\", "win32"), installerPath(windows, "win32"));
});
