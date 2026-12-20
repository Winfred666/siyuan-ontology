import { runExec } from "./Exec";

export const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export async function command(runtime: string, cwd: string, argv: string[], { signal }: { signal?: AbortSignal } = {}) {
    signal?.throwIfAborted();
    const result = await runExec({ runtime, cwd, argv }, signal);
    signal?.throwIfAborted();
    if (result.exit_code !== 0) throw new Error(result.stderr.trim() || `Command exited with code ${result.exit_code}`);
    return result.stdout;
}
