import { FileExplorerSkeleton } from './prefab-skeleton';
import { hasFileDraft } from './file-drafts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { atOrBelow, childPath, ExplorerTree, parentPath, type ExplorerEntry } from './explorer-tree';
import { checkEntryName, createEntry, errorMessage, listFiles, renameEntry, type DirectoryEntry } from './runtime-files';

export const runtimePath = (path: string) => path.replace(/^(\.\/)+/, '').replace(/\/$/, '') || (path.startsWith('/') ? '/' : '.');
const entryId = (path: string) => 'path:' + path;

export function RuntimeTree({ host, runtime, cwd, path, selected, onOpen }: {
  host: HostCapabilities; runtime: string; cwd: string; path: string; selected: string | null; onOpen: (path: string) => void;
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
      const contents = await listFiles(host, runtime, cwd, directory, controller.signal);
      if (!controller.signal.aborted) {
        setFolders(prior => ({ ...prior, [directory]: contents }));
        setError('');
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err));
    } finally {
      if (reads.current.get(directory) === controller) reads.current.delete(directory);
    }
  }, [host, runtime, cwd]);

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
    function contents(parent: string): ExplorerEntry[] {
      return (Object.prototype.hasOwnProperty.call(folders, parent) ? folders[parent] : []).map(({ directory, name }) => {
        const path = childPath(parent === '.' ? '' : parent, name);
        return { id: entryId(path), path, name, ...(directory && { children: contents(path) }) };
      });
    }
    return contents(root);
  }, [root, folders]);

  return <ExplorerTree entries={entries} rootPath={root} label="Runtime files"
    loading={!Object.prototype.hasOwnProperty.call(folders, root) && !error ? <FileExplorerSkeleton /> : undefined} loadError={error}
    selected={selected ? entryId(runtimePath(selected)) : undefined} revealed={revealed} onOpen={entry => onOpen(entry.path)}
    onToggle={(id, open) => {
      const directory = id.slice('path:'.length);
      if (open && !Object.prototype.hasOwnProperty.call(folders, directory) && !reads.current.has(directory)) void load(directory);
    }}
    create={async (kind, directory, name) => {
      await createEntry(host, runtime, cwd, childPath(directory, checkEntryName(name)), kind === 'folder');
      await load(directory);
    }}
    rename={async (entry, name) => {
      if (name === entry.name) return;
      const parent = parentPath(entry.path) || root;
      const target = runtimePath(childPath(parent, checkEntryName(name)));
      if (selected && atOrBelow(runtimePath(selected), entry.path)) throw new Error('Close the open file before renaming');
      if (hasFileDraft(runtime, cwd, entry.path) || hasFileDraft(runtime, cwd, target)) throw new Error('Save unsaved files before renaming');
      await renameEntry(host, runtime, cwd, entry.path, target);
      for (const [directory, request] of reads.current) {
        if (atOrBelow(directory, entry.path)) { request.abort(); reads.current.delete(directory); }
      }
      setFolders(prior => Object.fromEntries(Object.entries(prior).filter(([directory]) => !atOrBelow(directory, entry.path))));
      await load(parent);
    }}
  />;
}
