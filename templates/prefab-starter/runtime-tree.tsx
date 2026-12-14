import { FileExplorerSkeleton } from './prefab-skeleton';
import { hasFileDraft, subscribeDrafts } from './file-drafts';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { atOrBelow, childPath, ExplorerTree, parentPath, type ExplorerEntry } from './explorer-tree';
import { checkEntryName, createEntry, deleteEntry, errorMessage, listFiles, renameEntry, type DirectoryEntry } from './runtime-files';

export const runtimePath = (path: string) => path.replace(/^(\.\/)+/, '').replace(/\/$/, '') || (path.startsWith('/') ? '/' : '.');
const entryId = (path: string) => 'path:' + path;

export function UnsavedMark({ runtime, cwd, path }: { runtime: string; cwd: string; path: string }) {
  const dirty = useSyncExternalStore(subscribeDrafts, () => hasFileDraft(runtime, cwd, path), () => false);
  return dirty ? <span role="img" aria-label="Unsaved changes" title="Unsaved changes">●</span> : null;
}

export function RuntimeTree({ runtime, cwd, path, selected, onOpen }: {
  runtime: string; cwd: string; path: string; selected: string | null; onOpen: (path: string | null) => void;
}) {
  const root = runtimePath(path);
  const [folders, setFolders] = useState<Record<string, DirectoryEntry[]>>({});
  const reads = useRef(new Map<string, AbortController>());
  const [error, setError] = useState('');

  const load = useCallback(async (directory: string) => {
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
  }, [runtime, cwd]);

  useEffect(() => {
    const inflight = reads.current;
    return () => { inflight.forEach(request => request.abort()); inflight.clear(); };
  }, []);

  const ancestors = useMemo(() => {
    const paths = [];
    for (let directory = selected ? parentPath(runtimePath(selected)) : ''; directory && directory !== root; ) {
      if (root !== '.' && !atOrBelow(directory, root)) break;
      paths.unshift(directory);
      const parent = parentPath(directory);
      if (parent === directory) break;
      directory = parent;
    }
    return paths;
  }, [root, selected]);
  const revealed = useMemo(() => ancestors.map(entryId), [ancestors]);
  useEffect(() => {
    for (const directory of [root, ...ancestors]) {
      if (!Object.prototype.hasOwnProperty.call(folders, directory) && !reads.current.has(directory)) void load(directory);
    }
  }, [root, ancestors, folders, load]);

  const entries = useMemo(() => {
    const fileUri = (selectedFile: string) => `openui://FileExplorer?${new URLSearchParams({ runtime, cwd, path, selectedFile })}`;
    function contents(parent: string): ExplorerEntry[] {
      return (Object.prototype.hasOwnProperty.call(folders, parent) ? folders[parent] : []).map(({ directory, name }) => {
        const path = childPath(parent === '.' ? '' : parent, name);
        return { id: entryId(path), path, name, ...(directory ? { children: contents(path) }
          : { uri: fileUri(path), marker: <UnsavedMark runtime={runtime} cwd={cwd} path={path} /> }) };
      });
    }
    return contents(root);
  }, [root, folders, runtime, cwd, path]);

  function forget(path: string) {
    for (const [directory, request] of reads.current) {
      if (atOrBelow(directory, path)) { request.abort(); reads.current.delete(directory); }
    }
    setFolders(prior => Object.fromEntries(Object.entries(prior).filter(([directory]) => !atOrBelow(directory, path))));
  }

  return <ExplorerTree entries={entries} rootPath={root} label="Runtime files"
    loading={!Object.prototype.hasOwnProperty.call(folders, root) && !error ? <FileExplorerSkeleton /> : undefined} loadError={error}
    selected={selected ? entryId(runtimePath(selected)) : undefined} revealed={revealed} onOpen={entry => onOpen(entry.path)}
    onToggle={(id, open) => {
      const directory = id.slice('path:'.length);
      if (open && !Object.prototype.hasOwnProperty.call(folders, directory) && !reads.current.has(directory)) void load(directory);
    }}
    create={async (kind, directory, name) => {
      await createEntry(runtime, cwd, childPath(directory, checkEntryName(name)), kind === 'folder');
      await load(directory);
    }}
    move={async (entry, directory, name) => {
      const target = runtimePath(childPath(directory, name === undefined ? entry.name : checkEntryName(name)));
      if (target === entry.path) return;
      if (hasFileDraft(runtime, cwd, entry.path) || hasFileDraft(runtime, cwd, target)) throw new Error('Save unsaved files before moving or renaming');
      await renameEntry(runtime, cwd, entry.path, target);
      forget(entry.path);
      const file = selected && runtimePath(selected);
      if (file && atOrBelow(file, entry.path)) onOpen(target + file.slice(entry.path.length));
      const parent = parentPath(entry.path) || root;
      await Promise.all([load(parent), parent !== directory && load(directory)]);
    }}
    remove={async entry => {
      if (hasFileDraft(runtime, cwd, entry.path)) throw new Error('Save unsaved files before deleting');
      const directory = !!entry.children;
      const kind = directory ? 'folder and all its contents' : 'file';
      if (!window.confirm(`Delete ${kind}?\n${runtime}: ${cwd}\n${JSON.stringify(entry.path)}`)) return;
      await deleteEntry(runtime, cwd, entry.path, directory);
      forget(entry.path);
      if (selected && atOrBelow(runtimePath(selected), entry.path)) onOpen(null);
      await load(parentPath(entry.path) || root);
    }}
  />;
}
