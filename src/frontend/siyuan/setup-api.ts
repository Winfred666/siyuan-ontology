import type { AICapabilityManifest, Config } from "siyuan";
import { setupPolicyPatch, type SetupPlatform } from "./setup-policy";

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

export async function checkSetupVault(signal: AbortSignal) {
    const result = await setupRequest<{ notebooks: { id: string }[] }>("/api/notebook/lsNotebooks", {}, signal);
    if (result.notebooks.length) return "Existing notebooks found — we recommend using a dedicated vault for Ontology. Notes change only after confirming a starter import.";
    return "Empty vault ready — recommended for Ontology. Notes change only after confirming a starter import.";
}

export async function readSetupContext(signal: AbortSignal) {
    const [capabilities, config, workspace] = await Promise.all([
        setupRequest<AICapabilityManifest[]>("/api/ai/lsCapabilities", {}, signal),
        setupRequest<{ conf: Config.IConf }>("/api/system/getConf", {}, signal),
        setupRequest<{ workspaceDir: string }>("/api/system/getWorkspaceInfo", {}, signal),
    ]);
    if (!workspace.workspaceDir) throw new Error("Could not discover the local workspace.");
    const os = config.conf.system.os;
    const platform = os === "windows" ? "win32" : os;
    if (platform !== "darwin" && platform !== "linux" && platform !== "win32") throw new Error("Setup requires a supported desktop operating system.");
    return { patch: setupPolicyPatch(capabilities, config.conf.ai), workspace: workspace.workspaceDir, platform: platform as SetupPlatform };
}

export type SetupInstallation = { cli: boolean; exec: boolean };

export async function readSetupInstallation(signal: AbortSignal): Promise<SetupInstallation> {
    const response = await fetch("/api/file/getFile", { method: "POST", credentials: "same-origin", signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: "/data/storage/petal/ontology/installation.json" }),
    });
    if (response.status === 404) return { cli: false, exec: false };
    if (!response.ok) throw new Error("Could not check installation status.");
    const value = await response.json() as Partial<SetupInstallation> & { service?: boolean; code?: number };
    if (value.code === 404) return { cli: false, exec: false };
    if (value.code !== undefined) throw new Error("Could not check installation status.");
    return { cli: value.cli === true, exec: value.service === true };
}
