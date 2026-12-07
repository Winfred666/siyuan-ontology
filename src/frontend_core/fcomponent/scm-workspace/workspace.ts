import type { HostCapabilities } from "../../../contracts/host-capabilities";
import { git as executeGit } from "../git-cms-model";
import { command } from "../runtime-files";

export interface CommitEntry { hash: string; message: string; author: string; date: string }
export interface DiffFile { path: string; status: string; staged?: boolean; revision?: string; added?: string; deleted?: string }
interface CommandOptions { signal?: AbortSignal; accept?: number[] }

export function createWorkspace(host: HostCapabilities) {
  const git = (runtime: string, cwd: string, args: string[], options?: CommandOptions) =>
    executeGit(host, { runtime, cwd }, args, options?.signal, options?.accept);
  async function worktreeRoot(runtime: string, cwd: string, signal?: AbortSignal) {
    const root = (await git(runtime, cwd, ['rev-parse', '--show-toplevel'], { signal })).replace(/\r?\n$/, '');
    if (!root.startsWith('/')) throw new Error('Git did not return an absolute worktree path');
    return root;
  }
  const diffFlags = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames'];

  function parseStatus(raw: string) {
    const [branch, ...rows] = raw.split('\0').filter(Boolean);
    return { branch: branch.slice(3), files: rows.map(row => ({ path: row.slice(3), index: row[0], worktree: row[1] })) };
  }

  function parseNumstat(raw: string) {
    const parts = raw.split('\0'), files: [string, { added: string; deleted: string }][] = [];
    for (let i = 0; i < parts.length - 1; i++) {
      const [, added, deleted, path] = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(parts[i])!;
      files.push([path || parts[i += 2], { added, deleted }]);
    }
    return Object.fromEntries(files);
  }

  async function commitFiles(runtime: string, cwd: string, revision: string, signal?: AbortSignal) {
    const raw = await git(runtime, cwd, ['show', '--format=', '--name-status', '--no-renames', '--diff-merges=first-parent', '-z', revision, '--'], { signal });
    const parts = raw.split('\0');
    const files = [];
    for (let i = 0; i + 1 < parts.length; i += 2) files.push({ status: parts[i], path: parts[i + 1], revision });
    const counts = parseNumstat(await git(runtime, cwd, ['show', '--format=', '--diff-merges=first-parent', ...diffFlags, '--numstat', '-z', revision, '--'], { signal }));
    return files.map(file => ({ ...file, ...(counts[file.path] ?? { added: '0', deleted: '0' }) }));
  }

  function fileDiff(runtime: string, cwd: string, file: DiffFile, signal?: AbortSignal) {
    if (file.revision) return git(runtime, cwd, ['show', '--format=', '--diff-merges=first-parent', ...diffFlags, file.revision, '--', file.path], { signal });
    if (file.status === '?') return git(runtime, cwd, ['diff', ...diffFlags, '--no-index', '--', '/dev/null', file.path], { signal, accept: [0, 1] });
    return git(runtime, cwd, ['diff', ...diffFlags, ...(file.staged ? ['--cached'] : []), '--', file.path], { signal });
  }

  async function fileDiffContents(runtime: string, cwd: string, file: DiffFile, signal?: AbortSignal) {
    const { path, revision, staged, status } = file;
    const blob = (ref: string) => git(runtime, cwd, ['cat-file', 'blob', `${ref}:${path}`], { signal });
    const worktree = () => command(host, runtime, cwd, ['python3', '-c',
      'import os,pathlib,sys; p=pathlib.Path(sys.argv[1]); sys.stdout.buffer.write(os.fsencode(os.readlink(p)) if p.is_symlink() else p.read_bytes())',
      path], { signal });
    const [original, modified] = await Promise.all([
      status === 'A' || status === '?' ? '' : blob(revision ? revision + '^1' : staged ? 'HEAD' : ':0'),
      status === 'D' ? '' : revision ? blob(revision) : staged ? blob(':0') : worktree(),
    ]);
    return { original, modified };
  }

  const stage = (runtime: string, cwd: string, path: string) => git(runtime, cwd, ['add', '--', path]);
  const unstage = (runtime: string, cwd: string, path: string, unborn = false) => git(runtime, cwd, unborn ? ['rm', '--cached', '--', path] : ['restore', '--staged', '--', path]);
  const commit = (runtime: string, cwd: string, message: string) => git(runtime, cwd, ['commit', '-m', message]);
  const push = (runtime: string, cwd: string) => git(runtime, cwd, ['push']);
  const pull = (runtime: string, cwd: string) => git(runtime, cwd, ['pull', '--ff-only']);

  return { git, worktreeRoot, parseStatus, parseNumstat, commitFiles, fileDiff, fileDiffContents, stage, unstage, commit, push, pull };
}
export type Workspace = ReturnType<typeof createWorkspace>;
