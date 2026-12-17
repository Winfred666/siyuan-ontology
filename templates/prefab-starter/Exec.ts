import { runtimeUrls } from "./media-url";

interface ExecParams { runtime?: string; cwd?: string; argv: string[]; stdin?: string }
interface ExecResult { stdout: string; stderr: string; exit_code: number }

export async function runExec(params: ExecParams, signal?: AbortSignal): Promise<ExecResult> {
    const response = await fetch(runtimeUrls(params.runtime).exec, {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(params), signal, redirect: "error",
    });
    if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error || `Command endpoint returned HTTP ${response.status}.`);
    }
    return await response.json() as ExecResult;
}
