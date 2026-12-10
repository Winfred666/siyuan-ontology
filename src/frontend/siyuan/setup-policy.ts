import type { AICapabilityManifest, Config } from "siyuan";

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

export function cliHandoff(endpoint: string, patch: ReturnType<typeof setupPolicyPatch>) {
    const url = new URL(endpoint);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error("Enter an HTTP(S) kernel URL without credentials, query or fragment.");
    }
    const safe = url.href.replace(/\/$/, "").replace(/["\\$`]/g, "\\$&");
    return '# CLI/stdio MCP: inject SIYUAN_TOKEN through the host env/secret settings.\n' +
        `export SIYUAN_URL="${safe}" SIYUAN_TOKEN
# Requires Python 3 and siyuan-cli on PATH. Run to apply permissions, then start stdio MCP.
(
  : "\${SIYUAN_TOKEN:?Inject SIYUAN_TOKEN through the host env/secret settings}" &&
  siyuan-cli run POST /api/setting/patch --headers '{"Content-Type":"application/json"}' \\
    --body '${JSON.stringify(patch).replace(/'/g, "'\\''")}' |
    python3 -c 'import json,sys; r=json.load(sys.stdin); sys.exit(0 if r.get("status")==200 and r.get("body",{}).get("code")==0 else "Permissions were not applied; MCP not started.")' &&
  siyuan-cli mcp
)`;
}

export const execHandoff = `# Optional /exec at http://127.0.0.1:8000/exec for FileExplorer/Git. Never auto-start from the plugin.
OKF_RUNTIME_ROUTES='{"mac":"local","aliyun":"ssh:aliyun","pop-os":"ssh:pop-os"}' pnpm run runtime:serve`;
