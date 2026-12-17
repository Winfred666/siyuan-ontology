import { Tooltip } from '@base-ui/react/tooltip';
import { ArrowUpFromLine, ArrowUp, ArrowDown, Copy, Plus, Minus, GitBranch, X } from 'lucide-react';
import useSWR from 'swr';
import { useVisibleReads } from './visible-reads';
import { ScmSkeleton } from './skeleton';
import { CodeEditorSkeleton } from './prefab-skeleton';
import { FileExplorerSkeleton } from './prefab-skeleton';
import { useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { IconButton } from './prefab-controls';
import { ExpandList } from './expand-list';
import { errorMessage } from './runtime-files';
import { createWorkspace, type Workspace } from './workspace';
import type { CommitEntry, DiffFile } from './workspace';
import { FileIcon } from './file-icon';
import './scm-workspace.css';
import { DiffView, patchMetadata } from './diff-view';
import { loadHistory } from './load-history';
import { HistoryGraph } from './history-graph';


type SelectFile = (file: DiffFile) => void;
type Mutation = () => Promise<string>;
type FilesProps = {
  files: DiffFile[];
  selected?: DiffFile | null;
  onSelect: SelectFile;
  onStage?: (file: DiffFile) => void;
  busy?: boolean;
};
type Commit = CommitEntry & { refs?: string };
const listWidth = { min: 30, max: 65, initial: 40 };
export async function loadWorkspace(commands: Workspace, runtime: string, path: string, signal?: AbortSignal) {
  const { git, worktreeRoot, parseStatus, parseNumstat } = commands;
  const cwd = await worktreeRoot(runtime, path, signal);
  const status = parseStatus(await git(runtime, cwd, ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--branch'], { signal }));
  const flags = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--numstat', '-z'];
  const stats = (args: string[]) => git(runtime, cwd, ['diff', ...args, ...flags], { signal }).then(parseNumstat);
  const [stagedStats, unstagedStats] = await Promise.all([stats(['--cached']), stats([])]);
  for (const file of status.files.filter(file => file.index === '?')) {
    const raw = await git(runtime, cwd, ['diff', ...flags, '--no-index', '--', '/dev/null', file.path], { signal, accept: [0, 1] });
    unstagedStats[file.path] = Object.values(parseNumstat(raw))[0] ?? { added: '0', deleted: '0' };
  }
  const state = { ...status, stagedStats, unstagedStats };
  const totals = { files: new Set(state.files.map(file => file.path)).size, added: 0, deleted: 0 };
  if (totals.files) {
    const base = state.branch.startsWith('No commits yet on ')
      ? (await git(runtime, cwd, ['hash-object', '-t', 'tree', '--stdin'], { signal })).trim() : 'HEAD';
    const net = parseNumstat(await git(runtime, cwd, ['diff', base, '--no-ext-diff', '--no-textconv', '--no-renames', '--numstat', '-z', '--'], { signal }));
    const untracked = state.files.filter(file => file.index === '?').map(file => state.unstagedStats[file.path]);
    for (const { added, deleted } of [...Object.values(net), ...untracked]) {
      totals.added += Number(added) || 0;
      totals.deleted += Number(deleted) || 0;
    }
  }
  const commits = state.branch.startsWith('No commits yet on ') ? [] : await loadHistory(git, runtime, cwd, signal);
  return { ...state, commits, totals, cwd };
}
export type CheckoutLocation = { runtime: string; cwd: string };
const checkoutKey = ({ runtime, cwd }: CheckoutLocation) => JSON.stringify([runtime, cwd]);
export function checkoutLabel({ runtime, cwd }: CheckoutLocation, branch?: string) {
  const checkout = branch?.replace(/^(?:No commits yet on |Initial commit on )/, '').split('...')[0]
    ?? cwd.replace(/\/+$/, '').split('/').pop() ?? 'checkout';
  return runtime + ' · ' + checkout;
}

function useWorkspace() {
  return useMemo(() => createWorkspace(), []);
}

function Action({ label, icon, ...props }: ComponentProps<typeof IconButton> & { label: string }) {
  return <IconButton variant="tertiary" size="2-extra-small" title={label} aria-label={label} icon={icon} {...props} />;
}

export function Files({ files, selected, onSelect, onStage, busy }: FilesProps) {
  return <ul className="scm-files">{files.map(file => <li key={`${file.staged}:${file.path}`} className="workspace-row">
    <button className="workspace-row" title={file.path}
      aria-current={selected?.path === file.path && selected.revision === file.revision && selected.staged === file.staged}
      onClick={() => onSelect(file)}><FileIcon path={file.path} /><span>{file.path}</span><code className="file-badge" data-status={file.status}>{file.status === '?' ? 'U' : file.status}</code>
      {file.added === '-' ? <code className="file-counts">binary</code> : file.added != null && <code className="file-counts"><span data-status="A">+{file.added}</span> <span data-status="D">−{file.deleted}</span></code>}</button>
    {onStage && <Action className="scm-stage-action" size="2-extra-small" disabled={busy} label={`${file.staged ? 'Unstage' : 'Stage'} ${file.path}`} icon={file.staged ? <Minus /> : <Plus />}
      onClick={() => onStage(file)} />}
  </li>)}</ul>;
}

export function CommitRow({ runtime, cwd, entry, selected, onSelect }: {
  runtime: string; cwd: string; entry: Commit; selected?: DiffFile | null; onSelect: SelectFile;
}) {
  const { commitFiles } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<DiffFile[] | null>(null);
  const [error, setError] = useState('');
  const portal = useRef<HTMLElement>(null);
  useEffect(() => {
    const ctl = new AbortController();
    commitFiles(runtime, cwd, entry.hash, ctl.signal)
      .then(value => { if (!ctl.signal.aborted) setFiles(value); }, (err: unknown) => { if (!ctl.signal.aborted) setError(errorMessage(err)); });
    return () => ctl.abort();
  }, [runtime, cwd, entry.hash]);
  const added = files?.reduce((sum, file) => sum + (Number(file.added) || 0), 0);
  const deleted = files?.reduce((sum, file) => sum + (Number(file.deleted) || 0), 0);
  const message = entry.message || '(No commit message)';
  const refs = entry.refs?.replace(/refs\/(heads|remotes|tags)\//g, '');
  return <Tooltip.Root>
    <ExpandList open={open} onOpenChange={setOpen}
      label={<span className="scm-commit-label"><span>{message}</span>
        {files && <code className="file-counts" title={`${files.length} changed files`}>{files.length}f <span data-status="A">+{added}</span> <span data-status="D">−{deleted}</span></code>}
      </span>}
      wrapTrigger={trigger => <Tooltip.Trigger render={trigger} delay={250} ref={(node: HTMLElement | null) => { portal.current = node?.closest<HTMLElement>('.ontology-root') ?? null; }} />}>
      {error ? <p role="alert">{error}</p> : files ? files.length ? <Files files={files} selected={selected} onSelect={onSelect} /> : <p>No changed files.</p> : <FileExplorerSkeleton />}
    </ExpandList>
    <Tooltip.Portal container={portal}>
      <Tooltip.Positioner className="scm-commit-hover-position" positionMethod="fixed" side="right" align="start" sideOffset={4}>
        <Tooltip.Popup className="scm-commit-hover">
          <strong>{message}</strong>
          <div>{entry.author} · <time dateTime={entry.date}>{entry.date.replace('T', ' ')}</time></div>
          <div><code>{entry.hash}</code></div>
          {refs && <div>{refs}</div>}
        </Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  </Tooltip.Root>;
}

export default function ScmWorkspace({ checkouts, selectedFile, lines, onSelectedFileChange, onLinesChange }: {
  checkouts: CheckoutLocation[]; selectedFile?: string | null; lines?: number[] | null;
  onSelectedFileChange?: (path: string | null) => void; onLinesChange?: (lines: number[] | null) => void;
}) {
  const { git } = useWorkspace();
  const [selection, setSelection] = useState('');
  const [checkoutsOpen, setCheckoutsOpen] = useState(false);
  const [branches, setBranches] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  useEffect(() => {
    const ctl = new AbortController();
    checkouts.forEach(location => {
      void git(location.runtime, location.cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { signal: ctl.signal, accept: [0, 1] })
        .then(branch => { if (!ctl.signal.aborted) setBranches(current => ({ ...current, [checkoutKey(location)]: branch.trim() || 'detached HEAD' })); }, () => {});
    });
    return () => ctl.abort();
  }, [checkouts]);
  const location = checkouts.find(item => checkoutKey(item) === selection) ?? checkouts[0];
  const key = location && checkoutKey(location);
  return <>
    {location && key ? <Checkout key={key} {...location} selectedFile={selectedFile} lines={lines}  onSelectedFileChange={onSelectedFileChange} onLinesChange={onLinesChange} message={messages[key] ?? ''}
    setMessage={message => setMessages(current => ({ ...current, [key]: message }))}
    selector={(busy, branch) => <ExpandList className="scm-checkouts" open={checkoutsOpen} onOpenChange={setCheckoutsOpen} disabled={busy}
      ariaLabel={'Select checkout: ' + checkoutLabel(location, branch ?? branches[key])}
      label={<><GitBranch size={14} /><span>{checkoutLabel(location, branch ?? branches[key])}</span></>}>
      <div role="group" aria-label="Git checkouts">{checkouts.map(item => {
        const id = checkoutKey(item);
        return <button className="workspace-row" key={id} type="button" title={item.cwd}
          disabled={busy} aria-pressed={id === key} onClick={() => {
            setCheckoutsOpen(false);
            setSelection(id);
          }}><GitBranch size={14} /><span>{checkoutLabel(item, id === key ? branch ?? branches[id] : branches[id])}</span></button>;
      })}</div>
    </ExpandList>} /> : <p >No Git checkouts supplied.</p>}
  </>;
}

function changes(state: Awaited<ReturnType<typeof loadWorkspace>> | undefined, selection: DiffFile | null) {
  const staged = state?.files.filter(file => ![' ', '?'].includes(file.index)).map(file => ({ ...file, status: file.index, staged: true, ...(state.stagedStats[file.path] ?? { added: '0', deleted: '0' }) })) ?? [];
  const unstaged = state?.files.filter(file => file.worktree !== ' ').map(file => ({ ...file, status: file.worktree, staged: false, ...(state.unstagedStats[file.path] ?? { added: '0', deleted: '0' }) })) ?? [];
  const match = (file: DiffFile) => file.path === selection?.path;
  const selected: DiffFile | undefined = selection?.revision ? selection : selection?.staged
    ? staged.find(match) ?? unstaged.find(match) : unstaged.find(match) ?? staged.find(match);
  return { staged, unstaged, selected };
}

function Checkout({ runtime, cwd: path, selectedFile, lines, message, setMessage, selector, onSelectedFileChange, onLinesChange }: {
  onSelectedFileChange?: (path: string | null) => void; onLinesChange?: (lines: number[] | null) => void;
  selectedFile?: string | null; lines?: number[] | null;
  runtime: string; cwd: string; message: string; setMessage: (message: string) => void;
  selector: (busy: boolean, branch?: string) => ReactNode;
}) {
  const commands = useWorkspace();
  const { fileDiff, fileDiffContents, stage, unstage, commit, push, pull } = commands;
  const { ref, options } = useVisibleReads();
  const { data: state, error: readError, mutate: refreshStatus } = useSWR(['git-status', runtime, path],
    () => loadWorkspace(commands, runtime, path), options);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const error = actionError || (readError && errorMessage(readError));
  const [selection, setSelection] = useState<DiffFile | null>(null);
  const [listPercent, setListPercent] = useState(listWidth.initial);
  const workspace = useRef<HTMLElement>(null);
  const [worktreeOpen, setWorktreeOpen] = useState(true);
  const [changeGroups, setChangeGroups] = useState(['Staged Changes', 'Changes']);
  const cwd = state?.cwd;
  const { staged, unstaged, selected } = changes(state, selection);
  useEffect(() => {
    if (selectedFile === undefined || selectedFile === selection?.path) return;
    setSelection(unstaged.find(file => file.path === selectedFile) ?? staged.find(file => file.path === selectedFile) ?? null);
  }, [selectedFile, state]);
  const diff = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selection) {
      diff.current?.focus({ preventScroll: true });
      diff.current?.scrollTo(0, 0);
    }
  }, [selection]);
  // A quick stage/unstage can return to the same key with a different patch.
  const diffKey = selected && cwd
    ? ['git-diff', runtime, cwd, selected.path, selected.staged, selected.status, selected.revision] as const : null;
  const { data: patch, error: diffError, mutate: refreshDiff } = useSWR(diffKey,
    async ([, runtime, cwd, path, staged, status, revision]) => {
      const file = { path, staged, status, revision };
      const text = await fileDiff(runtime, cwd, file);
      const metadata = patchMetadata(text);
      const contents = metadata.includes('Binary file') ? undefined : await fileDiffContents(runtime, cwd, file, text);
      return { text, metadata, contents };
    }, selected?.revision ? { shouldRetryOnError: false, revalidateOnFocus: false, revalidateOnReconnect: false }
      : { ...options, dedupingInterval: 0 });
  async function mutate(action: Mutation, committed = false) {
    if (busy) return;
    setBusy(true); setActionError('');
    try { await action(); if (committed) setMessage(''); }
    catch (err) { setActionError(errorMessage(err)); }
    finally {
      const next = await refreshStatus();
      // SWR fetches a changed key on its own. Only revalidate a surviving diff in place.
      if (selected && !selected.revision && next?.cwd === cwd) {
        const after = changes(next, selection).selected;
        if (after?.staged === selected.staged && after?.status === selected.status) await refreshDiff();
      }
      setBusy(false);
    }
  }
  const patchText = patch?.text;
  const resizeList = (percent: number) => setListPercent(Math.min(listWidth.max, Math.max(listWidth.min, Math.round(percent))));
  const selectFile: SelectFile = file => {
    setSelection(file);
    onLinesChange?.(null);
    onSelectedFileChange?.(file.path);
  };
  return <div ref={ref} className="scm-card">{selector(busy, state?.branch)}{!state && !error ? <ScmSkeleton /> :
    <section ref={workspace} className="scm-workspace" data-diff-open={Boolean(selected)}
      style={{ '--scm-list-width': listPercent + '%' } as CSSProperties}><div className="scm-sidebar">
    {state && <div className="workspace-row scm-branch">
      <code className="file-counts" title="Uncommitted changed files, lines added and lines deleted">
        {state.totals.files} {state.totals.files === 1 ? 'file' : 'files'} <span data-status="A">+{state.totals.added}</span> <span data-status="D">−{state.totals.deleted}</span>
      </code></div>}
    <div className="scm-commit"><input aria-label="Commit message" placeholder="Message (staged changes only)" value={message} disabled={busy} onChange={event => setMessage(event.target.value)} />
</div>
    {error && <p role="alert">{error}</p>}
    {state && cwd && <>
      <div className="scm-toolbar" role="group" aria-label="Repository sync">
      <Action label="Commit staged changes" icon={<ArrowUpFromLine />} disabled={busy || !message.trim() || !staged.length} onClick={() => mutate(() => commit(runtime, cwd, message), true)} />
        <Action label="Push" icon={<ArrowUp />} disabled={busy} onClick={() => { void mutate(() => push(runtime, cwd)); }} />
        <Action label="Pull" icon={<ArrowDown />} disabled={busy} onClick={() => { void mutate(() => pull(runtime, cwd)); }} />
      </div>
      <ExpandList label={<span>Working tree · {state.totals.files}</span>} open={worktreeOpen} onOpenChange={setWorktreeOpen}>
        {([['Staged Changes', staged], ['Changes', unstaged]] as const).map(([title, files]) => <ExpandList key={title}
          label={<span>{title} ({files.length})</span>} open={changeGroups.includes(title)} empty={!files.length}
          onOpenChange={open => setChangeGroups(current => open ? [...current, title] : current.filter(group => group !== title))}>
          <Files files={files} selected={selected} onSelect={selectFile} busy={busy} onStage={file => mutate(() => file.staged
            ? unstage(runtime, cwd, file.path, state.branch.startsWith('No commits yet on ')) : stage(runtime, cwd, file.path))} />
        </ExpandList>)}
      </ExpandList>
      <section aria-label="Commit history"><h3>History</h3>
        <HistoryGraph commits={state.commits} renderCommit={entry => <CommitRow selected={selected} runtime={runtime} cwd={cwd} entry={entry} onSelect={selectFile} />} />
      </section>
    </>}
  </div>
  <div className="scm-splitter" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Source control list width"
    aria-valuemin={listWidth.min} aria-valuemax={listWidth.max} aria-valuenow={listPercent}
    onPointerDown={event => { if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId); }}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId) || !workspace.current) return;
      const { left, width } = workspace.current.getBoundingClientRect();
      resizeList((event.clientX - left) / width * 100);
    }}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      event.stopPropagation();
      resizeList(listPercent + (event.key === 'ArrowLeft' ? -3 : 3));
    }} />
  <section ref={diff} className="scm-diff" tabIndex={-1} aria-label="File diff">
    {selected ? <DiffView onLinesChange={onLinesChange} lines={lines} path={selected.path} metadata={patch?.metadata} contents={patch?.contents} heading={<div className="scm-pane-heading">
        <h3 title={selected.path}>{selected.path} · {selected.revision ? 'Commit' : selected.staged ? 'Staged' : 'Unstaged'}</h3>
        {patchText && <Action label="Copy patch" icon={<Copy />} onClick={() => { void navigator.clipboard.writeText(patchText); }} />}
        <Action label="Close diff" icon={<X />} onClick={() => { setSelection(null); onSelectedFileChange?.(null); }} />
      </div>}>
        {!patch && !diffError ? <CodeEditorSkeleton /> : null}
      </DiffView> : <p>Select a file to see its diff.</p>}
    {diffError && <p role="alert">{errorMessage(diffError)}</p>}
  </section></section>}</div>;
}
