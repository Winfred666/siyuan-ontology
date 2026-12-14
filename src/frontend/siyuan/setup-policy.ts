export type AgentSetupContract = {
    endpoint: string;
    capabilities: { id: string; name: string }[];
    policy: { overrides: Record<string, string> };
    manualReview: string[];
};

export function setupPolicyPatch({ policy, manualReview }: AgentSetupContract) {
    const overrides = { ...policy.overrides };
    for (const id of manualReview) overrides[id] = "deny";
    return { ai: {
        agent: { capabilityPolicy: { overrides } },
        mcp: { exposurePolicy: { overrides: policy.overrides } },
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
