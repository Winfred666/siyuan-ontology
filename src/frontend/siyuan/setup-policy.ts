import type { Config } from "siyuan";

export type AgentSetupContract = {
    endpoint: string;
    capabilities: { id: string; name: string }[];
    requiredNativeDeny: string[];
};

export function setupPolicyPatch(contract: AgentSetupContract, ai: Pick<Config.IAI, "agent" | "mcp">) {
    const overrides = Object.fromEntries<string>([
        ...contract.requiredNativeDeny.map(id => [id, "deny"] as const),
        ...contract.capabilities.map(({ id }) => [id, "allow"] as const),
    ]);
    const policy = (current: Config.ICapabilityPolicy) => ({
        ...current,
        overrides: { ...current.overrides, ...overrides },
    });
    return { ai: {
        agent: { capabilityPolicy: policy(ai.agent.capabilityPolicy) },
        mcp: { exposurePolicy: policy(ai.mcp.exposurePolicy) },
    } };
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
