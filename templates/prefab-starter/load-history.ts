import type { Workspace } from './workspace';
import type { CommitEntry } from './workspace';

export type HistoryEntry = CommitEntry & { parents: string[]; refs: string; upstream: boolean };

export async function loadHistory(git: Workspace['git'], runtime: string, cwd: string, signal?: AbortSignal): Promise<HistoryEntry[]> {
  const refs = (await git(runtime, cwd, ['for-each-ref', '--format=%(refname)%00%(upstream)%00%(HEAD)', 'refs/heads', 'refs/remotes'], { signal }))
    .trimEnd().split('\n').map(line => line.split('\0'));
  const main = refs.find(([ref]) => ref === 'refs/heads/main') ?? refs.find(([ref]) => ref === 'refs/heads/master');
  const upstream = refs.find(([, , head]) => head === '*')?.[1];
  const entries = new Map<string, HistoryEntry>();
  async function read(revisions: string[]) {
    const raw = await git(runtime, cwd, ['log', '-20', '--topo-order', '--decorate=full',
      '--format=%H%x00%s%x00%an%x00%aI%x00%P%x00%D', ...revisions, '--'], { signal });
    for (const line of raw.trimEnd().split('\n').filter(Boolean)) {
      const [hash, message, author, date, parents, refs] = line.split('\0');
      entries.set(hash, { hash, message, author, date, refs, upstream: Boolean(upstream && refs.split(', ').includes(upstream)), parents: parents ? parents.split(' ') : [] });
    }
  }
  await read(['--branches', '--remotes', 'HEAD']);
  const anchors = [main?.[0] || 'HEAD', ...(upstream ? [upstream] : [])];
  const missing = anchors.filter(ref => ![...entries.values()].some(entry =>
    entry.refs.split(', ').some(label => label === ref || label.endsWith(` -> ${ref}`) || (ref === 'HEAD' && label.startsWith('HEAD -> ')))));
  for (const ref of missing) await read([ref]);
  const visited = new Set<string>(), ordered: HistoryEntry[] = [];
  function visit(entry: HistoryEntry) {
    if (visited.has(entry.hash)) return;
    visited.add(entry.hash);
    entry.parents.forEach(hash => { const parent = entries.get(hash); if (parent) visit(parent); });
    ordered.push(entry);
  }
  [...entries.values()].reverse().forEach(visit);
  return ordered.reverse();
}
