import type { AICapabilityManifest, Config } from "siyuan";
import { instructionMarker, siyuanInstructions } from "./setup-prompts";

const shared = ["search", "sql", "outline", "ref", "image", "pdf"];
export const agentCapabilityNames = [...shared, "mcp", "question", "todo_write"];
export const mcpCapabilityNames = [...shared, "bookmark", "system", "workspace"];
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

function localBootstrap(endpoint: string) {
    const port = Number(new URL(endpoint).port) || (endpoint.startsWith("https:") ? 443 : 80);
    return `    pid = subprocess.check_output(["lsof", "-t", "-iTCP:${port}", "-sTCP:LISTEN"], text=True).split()[0]
    command = subprocess.check_output(["ps", "-p", pid, "-o", "command="], text=True)
    if "SiYuan-Kernel" not in command:
        raise ValueError("The local port does not belong to SiYuan.")
    workspace = Path(command.split("--workspace", 1)[1].lstrip("= ").split(" --", 1)[0].strip().strip('"'))
    sys.path.insert(0, str(workspace / "data/plugins/ontology/runtime"))`;
}

export function cliHandoff(endpoint: string, patch: ReturnType<typeof setupPolicyPatch>) {
    return `export PATH="$HOME/.local/bin:$PATH"
python3 - <<'PYTHON'
import json, re, subprocess, sys
from pathlib import Path
try:
${localBootstrap(endpoint)}
    from local import connection, install, request as post
    connection(workspace)
    _, _, program = install(workspace)
    instructions = post("/api/ai/agent/getInstructions", {})
    content = instructions["content"]
    marker = ${JSON.stringify(instructionMarker)}
    guidance = ${JSON.stringify(siyuanInstructions)}
    paragraph = re.escape(marker) + r"\\n[^\\n]*(?:\\n(?!\\n)[^\\n]*)*"
    remaining = re.sub(r"\\A" + paragraph + r"(?:\\n\\n|\\Z)|\\n\\n" + paragraph + r"(?=\\n\\n|\\Z)", "", content)
    updated = marker + "\\n" + guidance + ("\\n\\n" + remaining if remaining else "")
    if updated != content:
        post("/api/ai/agent/setInstructions", {"content": updated, "revision": instructions["revision"]})
    post("/api/setting/patch", json.loads(${JSON.stringify(JSON.stringify(patch))}))
    print("CLI ready. For stdio MCP, run: " + str(program) + " mcp")
except Exception:
    sys.exit("Could not install or configure siyuan-cli. Open this workspace locally and check Python 3 and uv.")
PYTHON`;
}

export function execHandoff(endpoint: string) {
    return `python3 - <<'PYTHON'
import subprocess, sys
from pathlib import Path
try:
${localBootstrap(endpoint)}
    from local import serve
    serve(workspace)
except KeyboardInterrupt:
    pass
except Exception:
    sys.exit("Could not start execution. Run on the SiYuan machine with Python 3 and uv installed.")
PYTHON`;
}
