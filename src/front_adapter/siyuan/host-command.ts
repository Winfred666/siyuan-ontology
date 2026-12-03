import type { execFile } from "node:child_process";

export function hostCommand(file: string, args: string[], cwd: string, signal?: AbortSignal, accept = [0]): Promise<string> {
    const host = window as Window & { require?: (name: string) => { execFile: typeof execFile } };
    const requireHost = host.require;
    if (!requireHost) return Promise.reject(new Error("Local commands require the SiYuan desktop app."));
    return new Promise((resolve, reject) => {
        requireHost("node:child_process").execFile(file, args,
            { cwd, signal, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
            (error, stdout, stderr) => error && !accept.includes(Number(error.code))
                ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout));
    });
}

export async function readHostTarget(nodeId: string): Promise<Record<string, unknown>> {
    if (!/^\d{14}-[a-z0-9]{7}$/i.test(nodeId)) throw new Error("A native document ID is required.");
    const response = await fetch("/api/query/sql", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stmt: `SELECT content, markdown FROM blocks WHERE root_id = '${nodeId}' AND type = 'c' ORDER BY sort, id LIMIT -1` }),
    });
    if (!response.ok) throw new Error(`Could not read host target (HTTP ${response.status}).`);
    const result = await response.json() as { code: number; msg: string; data?: { content: string; markdown: string }[] };
    if (result.code !== 0) throw new Error(result.msg || "Could not read host target.");
    const block = result.data?.find(row => /^`{3,}json\s*\n/i.test(row.markdown));
    const target: unknown = JSON.parse(block?.content || "{}");
    if (!target || typeof target !== "object" || Array.isArray(target)) throw new Error("Expected a JSON host target in the document.");
    return target as Record<string, unknown>;
}
