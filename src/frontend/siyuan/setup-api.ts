import type { Config } from "siyuan";
import { setupPolicyPatch, type AgentSetupContract, type SetupPlatform } from "./setup-policy";
import { setupInstructions } from "./setup-prompts";

export async function setupRequest<T>(path: string, data: object, signal: AbortSignal): Promise<T> {
    const response = await fetch(path, {
        method: "POST", credentials: "same-origin", signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error(`Setup request failed: ${path}`);
    const result = await response.json() as { code: number; data: T };
    if (result.code !== 0) throw new Error(`Setup request failed: ${path}`);
    return result.data;
}

export async function readSetupContext(signal: AbortSignal) {
    const [contract, config, workspace, instructions] = await Promise.all([
        fetch("/plugin/private/ontology/agent/capabilities", { credentials: "same-origin", cache: "no-store", signal }).then(async response => {
            if (!response.ok) throw new Error("Plugin capabilities are unavailable.");
            return await response.json() as AgentSetupContract;
        }),
        setupRequest<{ conf: Config.IConf }>("/api/system/getConf", {}, signal),
        setupRequest<{ workspaceDir: string }>("/api/system/getWorkspaceInfo", {}, signal),
        setupRequest<{ content: string; revision: string }>("/api/ai/agent/getInstructions", {}, signal),
    ]);
    if (!workspace.workspaceDir) throw new Error("Could not discover the local workspace.");
    const os = config.conf.system.os;
    const platform = os === "windows" ? "win32" : os;
    if (platform !== "darwin" && platform !== "linux" && platform !== "win32") throw new Error("Setup requires a supported desktop operating system.");
    const { ai } = config.conf;
    const patch = setupPolicyPatch(contract);
    const content = setupInstructions(instructions.content);
    const matches = (current: Config.ICapabilityPolicy, expected: AgentSetupContract["policy"]) =>
        Object.entries(expected.overrides).every(([id, value]) => current.overrides?.[id] === value);
    const writer = contract.capabilities.find(({ id }) => id.endsWith("/write_batch"));
    const noteWriter = writer && contract.sidechat.overrides[writer.id] === "allow"
        && contract.policy.overrides[writer.id] === "allow" ? "write_batch" : undefined;
    const applied = !!noteWriter && content === instructions.content
        && matches(ai.agent.capabilityPolicy, patch.ai.agent.capabilityPolicy)
        && matches(ai.mcp.exposurePolicy, patch.ai.mcp.exposurePolicy);
    return { patch, applied, instructions, content, noteWriter, endpoint: new URL(contract.endpoint, window.location.origin).href, workspace: workspace.workspaceDir, platform: platform as SetupPlatform };
}

export async function configureSetupAgents(signal: AbortSignal) {
    const context = await readSetupContext(signal);
    if (!context.noteWriter) throw new Error("Ontology write_batch is unavailable.");
    const { instructions, content } = context;
    if (content !== instructions.content) {
        await setupRequest("/api/ai/agent/setInstructions", { content, revision: instructions.revision }, signal);
    }
    await setupRequest("/api/setting/patch", context.patch, signal);
    return readSetupContext(signal);
}

export type SetupInstallation = { exec: boolean };

export async function readSetupInstallation(signal: AbortSignal): Promise<SetupInstallation> {
    const response = await fetch("/api/file/getFile", { method: "POST", credentials: "same-origin", signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: "/data/storage/petal/ontology/installation.json" }),
    });
    if (response.status === 404) return { exec: false };
    if (!response.ok) throw new Error("Could not check installation status.");
    const value = await response.json() as Partial<SetupInstallation> & { service?: boolean; code?: number };
    if (value.code === 404) return { exec: false };
    if (value.code !== undefined) throw new Error("Could not check installation status.");
    return { exec: value.service === true };
}
