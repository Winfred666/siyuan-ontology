import type { HostCapabilities } from "../../contracts/host-capabilities";

export interface GitTarget { runtime?: string; cwd: string }

export async function git(host: HostCapabilities, target: GitTarget, args: string[], signal?: AbortSignal, accept?: number[]): Promise<string> {
    if (typeof target.cwd !== "string" || !target.cwd.startsWith("/")) {
        throw new Error('Git requires an absolute "cwd".');
    }
    signal?.throwIfAborted();
    if (target.runtime !== undefined && typeof target.runtime !== "string") throw new Error('Expected a configured "runtime" name.');
    const result = await host.exec({ runtime: target.runtime, cwd: target.cwd,
        argv: ["git", "--literal-pathspecs", "-C", target.cwd, ...args] });
    if (!("stdout" in result)) throw new Error("Expected a buffered Git result.");
    signal?.throwIfAborted();
    if (!(accept ?? [0]).includes(result.exit_code)) throw new Error(result.stderr.trim() || `Git exited with code ${result.exit_code}.`);
    return result.stdout;
}
