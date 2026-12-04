import type { HostCapabilities } from "../../contracts/host-capabilities";
import { readPrefabTarget } from "./prefab-target";

export interface GitFile {
    path: string;
    status: string;
    staged: boolean;
}

export interface GitSnapshot {
    branch: string;
    files: readonly GitFile[];
    commits?: readonly { hash: string; message: string }[];
}

export async function git(host: HostCapabilities, nodeId: string, args: string[], signal?: AbortSignal, accept?: number[]): Promise<string> {
    const target = await readPrefabTarget(host, nodeId);
    if (typeof target.cwd !== "string" || !target.cwd.startsWith("/")) {
        throw new Error('Configure an absolute "cwd" in the document’s first JSON code block.');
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

function parseStatus(raw: string): Pick<GitSnapshot, "branch" | "files"> {
    const [header = "", ...rows] = raw.split("\0").filter(Boolean);
    const files: GitFile[] = [];
    for (const row of rows) {
        const path = row.slice(3);
        const [index, worktree] = row;
        if (index !== " " && index !== "?") files.push({ path, status: index, staged: true });
        if (worktree !== " ") files.push({ path, status: worktree, staged: false });
    }
    return { branch: header.slice(3), files };
}

const diffFlags = ["--no-ext-diff", "--no-textconv", "--no-color", "--no-renames"];

export async function readGit(host: HostCapabilities, id: string, signal: AbortSignal): Promise<GitSnapshot> {
    const raw = await git(host, id, ["status", "--porcelain=v1", "-z", "--branch", "--no-renames", "--untracked-files=all"], signal);
    const state = parseStatus(raw);
    const log = state.branch.startsWith("No commits yet on ") ? "" :
        await git(host, id, ["log", "-20", "-z", "--format=%H%x00%s"], signal);
    const parts = log.split("\0");
    const commits = [];
    for (let i = 0; i + 1 < parts.length; i += 2) commits.push({ hash: parts[i], message: parts[i + 1] });
    return { ...state, commits };
}

export async function diffGit(host: HostCapabilities, id: string, file: GitFile, signal: AbortSignal): Promise<string> {
    if (file.status === "?") {
        return git(host, id, ["diff", ...diffFlags, "--no-index", "--", "/dev/null", file.path], signal, [0, 1]);
    }
    return git(host, id, ["diff", ...diffFlags, ...(file.staged ? ["--cached"] : []), "--", file.path], signal);
}

export async function unstageGit(host: HostCapabilities, id: string, file: GitFile): Promise<void> {
    const raw = await git(host, id, ["status", "--porcelain=v1", "-z", "--branch", "--no-renames"]);
    await git(host, id, parseStatus(raw).branch.startsWith("No commits yet on ")
        ? ["rm", "--cached", "--", file.path] : ["restore", "--staged", "--", file.path]);
}
