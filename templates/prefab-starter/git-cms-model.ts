import { runExec } from "./Exec";

export interface GitTarget { runtime?: string; cwd: string }

export async function git(target: GitTarget, args: string[], signal?: AbortSignal, accept?: number[]): Promise<string> {
    if (typeof target.cwd !== "string" || !target.cwd.startsWith("/")) {
        throw new Error('Git requires an absolute "cwd".');
    }
    signal?.throwIfAborted();
    if (target.runtime !== undefined && typeof target.runtime !== "string") throw new Error('Expected a configured "runtime" name.');
    const result = await runExec({ runtime: target.runtime, cwd: target.cwd,
        argv: ["git", "--literal-pathspecs", "-C", target.cwd, ...args] }, signal);
    signal?.throwIfAborted();
    if (!(accept ?? [0]).includes(result.exit_code)) throw new Error(result.stderr.trim() || `Git exited with code ${result.exit_code}.`);
    return result.stdout;
}
