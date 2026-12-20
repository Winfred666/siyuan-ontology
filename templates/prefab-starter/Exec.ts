interface ExecParams { runtime?: string; cwd?: string; argv: string[]; stdin?: string }
interface ExecResult { stdout: string; stderr: string; exit_code: number }

function execUrl(runtime?: string) {
    if (typeof runtime !== "string" || !/^[A-Za-z][\w-]*$/.test(runtime)) throw new Error("Expected a named runtime.");
    const port = (window as Window & { prefabCompanionPort?: number }).prefabCompanionPort;
    if (port === undefined) return location.origin + "/_svc/exec";
    const url = new URL(location.origin);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("Expected a loopback Gallery and a valid companion port.");
    }
    url.port = String(port);
    return url.origin + "/exec";
}

export async function runExec(params: ExecParams, signal?: AbortSignal): Promise<ExecResult> {
    const response = await fetch(execUrl(params.runtime), {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(params), signal, redirect: "error",
    });
    if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error || `Command endpoint returned HTTP ${response.status}.`);
    }
    return await response.json() as ExecResult;
}
