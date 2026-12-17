import { FileExplorerSkeleton } from './prefab-skeleton';
import { absolutePath } from './media-url';
import { hasFileDraft, subscribeDrafts } from './file-drafts';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { atOrBelow, childPath, ExplorerTree, parentPath, type ExplorerEntry } from './explorer-tree';
import { checkEntryName, createEntry, deleteEntry, errorMessage, listFiles, renameEntry, type DirectoryEntry } from './runtime-files';

export function UnsavedMark({ runtime, cwd, path }: { runtime: string; cwd: string; path: string }) {
  const dirty = useSyncExternalStore(subscribeDrafts, () => hasFileDraft(runtime, cwd, path), () => false);
  return dirty ? <span role="img" aria-label="Unsaved changes" title="Unsaved changes">●</span> : null;
}

export function RuntimeTree({ runtime, cwd, path, selected, onOpen }: {
  runtime: string; cwd: string; path: string; selected: string | null; onOpen: (path: string | null) => void;
}) {
  const root = absolutePath(cwd, path);
  const file = selected && absolutePath(cwd, selected);
  const prefix = absolutePath(cwd, '.').replace(/\/$/, '') + '/';
  const selection = useCallback((path: string) => path.startsWith(prefix) ? path.slice(prefix.length) : path, [prefix]);
  const [folders, setFolders] = useState<Record<string, DirectoryEntry[]>>({});
  const reads = useRef(new Map<string, AbortController>());
  const [error, setError] = useState('');

  const load = useCallback(async (directory: string, refresh = false) => {
    if (!refresh && (folders[directory] || reads.current.has(directory))) return;
    reads.current.get(directory)?.abort();
    const controller = new AbortController();
    reads.current.set(directory, controller);
    try {
      const contents = await listFiles(runtime, cwd, directory, controller.signal);
      if (!controller.signal.aborted) {
        setFolders(prior => ({ ...prior, [directory]: contents }));
        setError('');
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err));
    } finally {
      if (reads.current.get(directory) === controller) reads.current.delete(directory);
    }
  }, [runtime, cwd, folders]);

  useEffect(() => {
    const inflight = reads.current;
    return () => { inflight.forEach(request => request.abort()); inflight.clear(); };
  }, []);

  const ancestors = useMemo(() => {
    const paths = [];
    for (let directory = file ? parentPath(file) : ''; directory && directory !== root; ) {
      if (!atOrBelow(directory, root)) break;
      paths.unshift(directory);
      directory = parentPath(directory);
    }
    return paths;
  }, [root, file]);
  useEffect(() => {
    for (const directory of [root, ...ancestors]) void load(directory);
  }, [root, ancestors, load]);

  const entries = useMemo(() => {
    const fileUri = (selectedFile: string) => `openui://FileExplorer?${new URLSearchParams({ runtime, cwd, path, selectedFile: selection(selectedFile) })}`;
    function contents(parent: string): ExplorerEntry[] {
      return (folders[parent] ?? []).map(({ isDir, name }) => {
        const path = childPath(parent, name);
        return { id: path, path, name, ...(isDir ? { children: contents(path) }
          : { uri: fileUri(path), marker: <UnsavedMark runtime={runtime} cwd={cwd} path={path} /> }) };
      });
    }
    return contents(root);
  }, [root, folders, runtime, cwd, path, selection]);

  function forget(path: string) {
    for (const [directory, request] of reads.current) {
      if (atOrBelow(directory, path)) { request.abort(); reads.current.delete(directory); }
    }
    setFolders(prior => Object.fromEntries(Object.entries(prior).filter(([directory]) => !atOrBelow(directory, path))));
  }

  return <ExplorerTree entries={entries} rootPath={root} label="Runtime files"
    loading={!folders[root] && !error ? <FileExplorerSkeleton /> : undefined} loadError={error}
    selected={file || undefined} revealed={ancestors} onOpen={entry => onOpen(selection(entry.path))}
    onToggle={(directory, open) => { if (open) void load(directory, true); }}
    create={async (kind, directory, name) => {
      await createEntry(runtime, cwd, childPath(directory, checkEntryName(name)), kind === 'folder');
      await load(directory, true);
    }}
    move={async (entry, directory, name) => {
      const target = childPath(directory, name === undefined ? entry.name : checkEntryName(name));
      if (target === entry.path) return;
      if (hasFileDraft(runtime, cwd, entry.path) || hasFileDraft(runtime, cwd, target)) throw new Error('Save unsaved files before moving or renaming');
      await renameEntry(runtime, cwd, entry.path, target);
      forget(entry.path);
      if (file && atOrBelow(file, entry.path)) onOpen(selection(target + file.slice(entry.path.length)));
      const parent = parentPath(entry.path);
      await Promise.all([load(parent, true), parent !== directory && load(directory, true)]);
    }}
    remove={async entry => {
      if (hasFileDraft(runtime, cwd, entry.path)) throw new Error('Save unsaved files before deleting');
      const directory = !!entry.children;
      const kind = directory ? 'folder and all its contents' : 'file';
      if (!window.confirm(`Delete ${kind}?\n${runtime}: ${cwd}\n${JSON.stringify(entry.path)}`)) return;
      await deleteEntry(runtime, cwd, entry.path, directory);
      forget(entry.path);
      if (file && atOrBelow(file, entry.path)) onOpen(null);
      await load(parentPath(entry.path), true);
    }}
  />;
}
