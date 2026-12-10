import type { AICapabilityManifest, Config } from "siyuan";

const shared = ["search", "sql", "outline", "ref", "image", "pdf"];
export const agentCapabilityNames = [...shared, "mcp", "question", "todo_write"];
export const mcpCapabilityNames = [...shared, "bookmark", "system", "workspace"];
export const setupInstructions = "You are an AI assistant working in SiYuan Ontology. Use siyuan-cli for Canvas and note edits, or its stdio MCP tools (siyuan-cli mcp). Run siyuan-cli --help for commands. Supply SIYUAN_URL and SIYUAN_TOKEN through the host environment; read existing state before changing it.";
const frontend = ["focus_block", "open_document", "open_search"];

type Policies = Pick<Config.IAI, "agent" | "mcp">;

export function setupPolicyPatch(capabilities: AICapabilityManifest[], ai: Policies) {
    const resolve = (names: string[]) => names.map(name => {
        const capability = capabilities.find(item => item.source === "native" && item.runtime === "kernel" && item.name === name);
        if (!capability) throw new Error(`Native capability unavailable: ${name}. No policies changed.`);
        return capability.id;
    });
    const policy = (current: Config.ICapabilityPolicy, allowed: string[]) => ({
        default: "deny",
        overrides: Object.fromEntries<string>([
            ...Object.keys(current?.overrides ?? {}).map(id => [id, "deny"] as const),
            ...allowed.map(id => [id, "allow"] as const),
        ]),
    });
    return { ai: {
        agent: { capabilityPolicy: policy(ai.agent.capabilityPolicy,
            [...resolve(agentCapabilityNames), ...frontend.map(name => `native/frontend/${name}`)]) },
        mcp: { exposurePolicy: policy(ai.mcp.exposurePolicy, resolve(mcpCapabilityNames)) },
    } };
}

export function cliHandoff(endpoint: string, patch: ReturnType<typeof setupPolicyPatch>) {
    const url = new URL(endpoint);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error("Enter an HTTP(S) kernel URL without credentials, query or fragment.");
    }
    const safe = url.href.replace(/\/$/, "").replace(/["\\$`]/g, "\\$&");
    return '# CLI/stdio MCP: inject SIYUAN_TOKEN through the host env/secret settings.\n' +
        `export SIYUAN_URL="${safe}" SIYUAN_TOKEN
export PATH="$HOME/.local/bin:$PATH"
# Install the packaged CLI, update setup, then start stdio MCP. Requires Python 3 and uv.
(
  : "\${SIYUAN_TOKEN:?Inject SIYUAN_TOKEN through the host env/secret settings}" &&
  python3 - <<'PYTHON' &&
import json, os, shlex, shutil, subprocess, sys, urllib.request
from pathlib import Path

def request(path, body):
    req = urllib.request.Request(os.environ["SIYUAN_URL"] + path,
        data=json.dumps(body).encode(), headers={"Content-Type": "application/json",
            "Authorization": "Token " + os.environ["SIYUAN_TOKEN"]})
    with urllib.request.urlopen(req, timeout=60) as response:
        return response.read()

def post(path, body):
    reply = json.loads(request(path, body))
    if reply.get("code") != 0:
        raise ValueError("Native request failed")
    return reply.get("data")

try:
    if not shutil.which("uv"):
        sys.exit("Install uv first: https://docs.astral.sh/uv/getting-started/installation/")
    source = "/data/plugins/ontology/runtime"
    entries = post("/api/file/readDir", {"path": source + "/cli"})
    files = ["pyproject.toml", "uv.lock", ".python-version"] + ["cli/" + item["name"]
        for item in entries if not item["isDir"] and item["name"].endswith(".py") and not item["name"].startswith("test_")]
    runtime = Path.home() / ".local/share/siyuan-cli/runtime"
    shutil.rmtree(runtime / "cli", ignore_errors=True)
    (runtime / "cli").mkdir(parents=True, exist_ok=True)
    for name in files:
        (runtime / name).write_bytes(request("/api/file/getFile", {"path": source + "/" + name}))
    program = Path.home() / ".local/bin/siyuan-cli"
    program.parent.mkdir(parents=True, exist_ok=True)
    program.write_text("#!/bin/sh\\nexec uv run --project " + shlex.quote(str(runtime)) +
        " --directory " + shlex.quote(str(runtime)) + ' --frozen --no-dev python -B -m cli "$@"\\n')
    program.chmod(0o755)
    subprocess.run([str(program), "--help"], stdout=subprocess.DEVNULL, check=True)
    guidance = ${JSON.stringify(setupInstructions)}
    instructions = post("/api/ai/agent/getInstructions", {})
    content = instructions["content"]
    if guidance not in content:
        post("/api/ai/agent/setInstructions", {
            "content": content + ("\\n\\n" if content else "") + guidance,
            "revision": instructions["revision"]})
    post("/api/setting/patch", json.loads(${JSON.stringify(JSON.stringify(patch))}))
except (OSError, ValueError, subprocess.SubprocessError):
    sys.exit("Could not install or configure siyuan-cli; MCP not started.")
PYTHON
  "$HOME/.local/bin/siyuan-cli" mcp
)`;
}

export const execHandoff = `# Optional /exec at http://127.0.0.1:8000/exec for FileExplorer/Git. Never auto-start from the plugin.
OKF_RUNTIME_ROUTES='{"mac":"local","aliyun":"ssh:aliyun","pop-os":"ssh:pop-os"}' pnpm run runtime:serve`;
