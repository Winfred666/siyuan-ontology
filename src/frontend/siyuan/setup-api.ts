import type { AICapabilityManifest, Config } from "siyuan";
import { setupPolicyPatch } from "./setup-policy";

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
    if (result.notebooks.length) return "Existing notebooks found — we recommend using a dedicated vault for Ontology. Setup never modifies your notes.";
    return "Empty vault ready — recommended for Ontology. Setup never modifies your notes.";
}

export async function readSetupPolicies(signal: AbortSignal) {
    const [capabilities, config] = await Promise.all([
        setupRequest<AICapabilityManifest[]>("/api/ai/lsCapabilities", {}, signal),
        setupRequest<{ conf: Config.IConf }>("/api/system/getConf", {}, signal),
    ]);
    return setupPolicyPatch(capabilities, config.conf.ai);
}

export function setupHostEndpoint() {
    const origin = globalThis.location?.origin ?? "";
    return /^https?:\/\//.test(origin) ? origin : "https://your-kernel.example";
}
