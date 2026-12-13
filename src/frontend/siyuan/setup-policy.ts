import type { Config } from "siyuan";

export type AgentSetupContract = {
    endpoint: string;
    capabilities: { id: string; name: string }[];
    requiredNativeDeny: string[];
};

const independent = new Set(["image", "mcp", "memory", "pdf", "ref", "skill", "template", "web_fetch"]
    .map(name => "native/backend/" + name));

type SetupAI = Pick<Config.IAI, "agent" | "mcp">;

export function setupPolicyPatch(contract: AgentSetupContract, ai: SetupAI, restore: string[] = []) {
    const overrides = Object.fromEntries<string>([
        ...contract.requiredNativeDeny.filter(id => !independent.has(id)).map(id => [id, "deny"] as const),
        ...contract.capabilities.map(({ id }) => [id, "allow"] as const),
    ]);
    const denied: string[] = [];
    const policy = (scope: string, current: Config.ICapabilityPolicy) => {
        const patch: Record<string, string | null> = { ...overrides };
        for (const id of independent) {
            if (current.default !== "allow" || current.overrides?.[id] !== "deny") continue;
            const key = scope + ": " + id.slice("native/backend/".length);
            if (restore.includes(key)) patch[id] = null;
            else denied.push(key);
        }
        return { overrides: patch };
    };
    const patch = { ai: {
        agent: { capabilityPolicy: policy("Agent", ai.agent.capabilityPolicy) },
        mcp: { exposurePolicy: policy("MCP", ai.mcp.exposurePolicy) },
    } };
    return { patch, denied };
}

export type SetupPlatform = "darwin" | "linux" | "win32";

export function installerPath(workspace: string, platform: SetupPlatform) {
    return workspace.replace(/[\\/]$/, "") + "/data/plugins/ontology/runtime/install." + (platform === "win32" ? "ps1" : "command");
}

export function execHandoff(workspace: string, platform: SetupPlatform, action: "install" | "stop" = "install") {
    const quote = (value: string) => platform === "win32" ? "'" + value.replace(/'/g, "''") + "'" : "'" + value.replace(/'/g, "'\\''") + "'";
    const command = platform === "win32" ? "powershell.exe -NoProfile -ExecutionPolicy Bypass -File " : "sh ";
    const installer = command + quote(installerPath(workspace, platform));
    const runtime = platform === "win32" ? '"$HOME\\.local\\share\\siyuan-cli\\runtime\\local.py"' : '"$HOME/.local/share/siyuan-cli/runtime/local.py"';
    return action === "install" ? installer : installer + " " + runtime + " service stop";
}
