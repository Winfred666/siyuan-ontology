interface ExecParams { runtime?: string; cwd: string; argv: string[]; stdin?: string }
interface ExecResult { stdout: string; stderr: string; exit_code: number }

export async function runExec(params: ExecParams, signal?: AbortSignal): Promise<ExecResult> {
    const configResponse = await fetch("/plugin/private/ontology/command/config", { cache: "no-store", signal });
    if (!configResponse.ok) throw new Error(`Execution engine configuration is unavailable (HTTP ${configResponse.status}).`);
    const config = await configResponse.json() as { endpoint: string };
    if (!config.endpoint) throw new Error("Execution engine is not configured.");
    const endpoint = new URL(config.endpoint);
    if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.pathname !== "/exec") throw new Error("Expected an HTTP /exec endpoint.");
    const response = await fetch(endpoint.href, {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(params), signal, redirect: "error",
    });
    if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error || `Command endpoint returned HTTP ${response.status}.`);
    }
    return await response.json() as ExecResult;
}
