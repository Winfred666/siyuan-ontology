import type { GitCmsIO, GitFile, GitSnapshot } from "../../front/fcomponent/prefab-io";
import { hostCommand, readHostTarget } from "./host-command";

async function git(nodeId: string, args: string[], signal?: AbortSignal, accept?: number[]): Promise<string> {
    const target = await readHostTarget(nodeId);
    if (typeof target.cwd !== "string" || !target.cwd.startsWith("/")) {
        throw new Error('Configure an absolute local "cwd" in the document’s first JSON code block.');
    }
    return hostCommand("git", ["--literal-pathspecs", "-C", target.cwd, ...args], target.cwd, signal, accept);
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

export const gitCmsIO: GitCmsIO = {
    async read(id, signal) {
        const raw = await git(id, ["status", "--porcelain=v1", "-z", "--branch", "--no-renames", "--untracked-files=all"], signal);
        const state = parseStatus(raw);
        const log = state.branch.startsWith("No commits yet on ") ? "" :
            await git(id, ["log", "-20", "-z", "--format=%H%x00%s"], signal);
        const parts = log.split("\0");
        const commits = [];
        for (let i = 0; i + 1 < parts.length; i += 2) commits.push({ hash: parts[i], message: parts[i + 1] });
        return { ...state, commits };
    },
    async diff(id, file, signal) {
        if (file.status === "?") {
            return git(id, ["diff", ...diffFlags, "--no-index", "--", "/dev/null", file.path], signal, [0, 1]);
        }
        return git(id, ["diff", ...diffFlags, ...(file.staged ? ["--cached"] : []), "--", file.path], signal);
    },
    async stage(id, file) { await git(id, ["add", "--", file.path]); },
    async unstage(id, file) {
        const raw = await git(id, ["status", "--porcelain=v1", "-z", "--branch", "--no-renames"]);
        await git(id, parseStatus(raw).branch.startsWith("No commits yet on ")
            ? ["rm", "--cached", "--", file.path] : ["restore", "--staged", "--", file.path]);
    },
    async commit(id, message) { await git(id, ["commit", "-m", message]); },
    async push(id) { await git(id, ["push"]); },
    async pull(id) { await git(id, ["pull", "--ff-only"]); },
};
