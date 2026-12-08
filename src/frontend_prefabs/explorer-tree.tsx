import type { NodeRendererProps, RowRendererProps, TreeApi } from 'react-arborist';
import { useCallback, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FileIcon } from './file-icon';
import { errorMessage } from './runtime-files';
import './explorer-tree.css';
import { lazy } from 'react';

const vendorURL0 = "https://esm.sh/lucide-react@1.87.0?external=react,react-dom&exports=ChevronDown,ChevronRight,FilePlus,FolderPlus";
const vendorURL1 = "https://esm.sh/@base-ui/react@1.9.0/context-menu?external=react,react-dom&bundle";
const vendorURL2 = "https://esm.sh/react-arborist@5.0.0?external=react,react-dom&bundle";

export type ExplorerEntry = {
  id: string;
  path: string;
  name: string;
  children?: ExplorerEntry[];
  renameable?: boolean;
};
export type CreateKind = 'file' | 'folder';
export const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/'))) || (path.startsWith('/') ? '/' : '');
export const childPath = (parent: string, name: string) => parent === '/' ? '/' + name : [parent, name].filter(Boolean).join('/');
export const atOrBelow = (path: string, parent: string) => path === parent || path.startsWith(parent === '/' ? '/' : parent + '/');
const noDragInstructions = { screenReaderInstructions: { draggable: '' } };

async function loadExplorerTree() {
  const { ChevronDown, ChevronRight, FilePlus, FolderPlus } = await import(vendorURL0) as typeof import('lucide-react');
  const { ContextMenu } = await import(vendorURL1) as typeof import('@base-ui/react/context-menu');
  const { Tree } = await import(vendorURL2) as typeof import('react-arborist');
  function Row({ node, attrs, innerRef, children, openOnClick }: RowRendererProps<ExplorerEntry> & { openOnClick?: boolean }) {
    return <div {...attrs} ref={innerRef} data-entry-id={node.id} aria-expanded={node.isInternal ? node.isOpen : undefined}
      onFocus={event => event.stopPropagation()}
      onClick={event => {
        if (node.isEditing) return;
        if (openOnClick && node.isLeaf) node.handleClick(event);
        else node.select();
      }}
      onDoubleClick={() => {
        if (!node.isEditing && !openOnClick) node.activate();
      }}>{children}</div>;
  }

  function OpenRow(props: RowRendererProps<ExplorerEntry>) { return <Row {...props} openOnClick />; }

  function NameInput({ node }: Pick<NodeRendererProps<ExplorerEntry>, 'node'>) {
    const field = useRef<HTMLInputElement>(null);
    const waiting = useRef(false);
    useLayoutEffect(() => {
      const input = field.current!;
      input.focus();
      const extension = node.isInternal ? null : /\.[^.]+$/.exec(input.value);
      input.setSelectionRange(0, extension?.index || input.value.length);
    }, [node.id, node.isInternal]);
    return <input ref={field} aria-label="Rename" defaultValue={node.data.name} onContextMenu={event => event.stopPropagation()}
      onBlur={() => { if (!waiting.current) node.reset(); }}
      onKeyDown={event => {
        event.stopPropagation();
        if (waiting.current || event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') { event.preventDefault(); node.reset(); }
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const input = event.currentTarget;
        waiting.current = input.readOnly = true;
        void node.tree.submit(node, input.value).catch(() => {
          waiting.current = input.readOnly = false;
          input.focus();
        });
      }} />;
  }

  function Entry({ node, style }: NodeRendererProps<ExplorerEntry>) {
    const Arrow = node.isOpen ? ChevronDown : ChevronRight;
    return <div className="okf-explorer-entry" style={style} title={node.data.name}
      onClick={() => { if (node.isInternal && !node.isEditing) node.toggle(); }}>
      <span className="okf-explorer-arrow" aria-hidden="true">{node.isInternal && <Arrow size={14} />}</span>
      <FileIcon folder={node.isInternal ? node.isOpen ? 'open' : 'closed' : undefined} />
      {node.isEditing ? <NameInput node={node} /> : <span className="okf-explorer-name">{node.data.name}</span>}
    </div>;
  }

  function ExplorerTree({ entries, label, onOpen, selected, revealed, onToggle,
    rootPath, create, rename, loadError, loading }: {
    entries: ExplorerEntry[];
    label: string;
    onOpen: (entry: ExplorerEntry) => void;
    selected?: string;
    revealed?: string[];
    onToggle?: (id: string, open: boolean) => void;
    rootPath: string;
    create: (kind: CreateKind, directory: string, name: string) => Promise<void>;
    rename: (entry: ExplorerEntry, name: string) => Promise<void>;
    loadError?: string;
    loading?: ReactNode;
  }) {
    const pane = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLDivElement>(null);
    const menuContainer = useRef<HTMLElement>(null);
    const bindTrigger = useCallback((element: HTMLDivElement | null) => {
      trigger.current = element;
      menuContainer.current = element?.closest<HTMLElement>('.okf-root') ?? null;
    }, []);
    const tree = useRef<TreeApi<ExplorerEntry>>(null);
    const syncing = useRef(false);
    const [height, setHeight] = useState(0);
    const [target, setTarget] = useState<string>();
    const [newEntry, setNewEntry] = useState<{ kind: CreateKind; directory: string }>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const selectedRef = useRef<string | undefined>(undefined);
    useLayoutEffect(() => {
      const element = pane.current!;
      const measure = (pixels: number) => { if (pixels > 0) setHeight(pixels); };
      measure(element.clientHeight);
      const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.height));
      observer.observe(element);
      return () => observer.disconnect();
    }, []);
    useLayoutEffect(() => {
      const api = tree.current;
      if (!api) return;
      syncing.current = true;
      for (const id of revealed ?? []) api.open(id);
      syncing.current = false;
      if (selected === selectedRef.current) return;
      if (!selected) { selectedRef.current = undefined; api.deselectAll(); return; }
      const frame = requestAnimationFrame(() => {
        if (api.get(selected)) {
          selectedRef.current = selected;
          api.select(selected, { focus: false });
        }
      });
      return () => cancelAnimationFrame(frame);
    }, [entries, height, revealed, selected]);

    async function operate(work: () => Promise<void>) {
      if (busyRef.current) throw new Error('Another file operation is in progress');
      busyRef.current = true;
      setBusy(true);
      setError('');
      try { await work(); }
      catch (cause) { setError(errorMessage(cause)); throw cause; }
      finally { busyRef.current = false; setBusy(false); }
    }
    const menuNode = tree.current?.get(target ?? null);
    const afterMenu = (action: () => void) => requestAnimationFrame(action);
    const startCreate = (kind: CreateKind, node?: typeof menuNode) => {
      const directory = !node ? rootPath : node.isInternal ? node.data.path : parentPath(node.data.path) || rootPath;
      setError('');
      if (node?.isInternal) node.open();
      setNewEntry({ kind, directory });
    };
    const finishCreate = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!newEntry || busyRef.current) return;
      const name = String(new FormData(event.currentTarget).get('name') ?? '');
      void operate(() => create(newEntry.kind, newEntry.directory, name))
        .then(() => { setNewEntry(undefined); trigger.current?.focus(); }).catch(() => {});
    };
    const startRename = (node: typeof menuNode) => {
      if (!node || !node.isEditable || busyRef.current) return;
      setError('');
      setNewEntry(undefined);
      node.select();
      void node.edit();
    };
    return <div className="okf-explorer-tree nodrag nopan nowheel">
      <div className="okf-explorer-actions" aria-label={label + ' actions'}>
        <button type="button" aria-label="New File" title="New File" disabled={busy} onClick={() => startCreate('file', tree.current?.selectedNodes[0])}><FilePlus size={15} aria-hidden="true" /></button>
        <button type="button" aria-label="New Folder" title="New Folder" disabled={busy} onClick={() => startCreate('folder', tree.current?.selectedNodes[0])}><FolderPlus size={15} aria-hidden="true" /></button>
      </div>
      {newEntry && <form className="okf-explorer-create" title={newEntry.directory || label} onSubmit={finishCreate} key={newEntry.kind + newEntry.directory} onKeyDown={event => {
        if (event.key === 'Escape' && !busy) { event.preventDefault(); setNewEntry(undefined); trigger.current?.focus(); }
      }}>
        <input autoFocus required aria-label={newEntry.kind === 'file' ? 'New file name' : 'New folder name'} name="name"
          placeholder={newEntry.kind === 'file' ? 'File name' : 'Folder name'} readOnly={busy} />
        <button type="submit" disabled={busy}>Create</button>
        <button type="button" disabled={busy} onClick={() => { setNewEntry(undefined); trigger.current?.focus(); }}>Cancel</button>
      </form>}
      {(error || loadError) && <p className="okf-explorer-error" role="alert">{error || loadError}</p>}
      <div className="okf-explorer-viewport" ref={pane}>
        <ContextMenu.Root disabled={busy} onOpenChange={(open, details) => {
          if (!open) return;
          const element = details.event.target;
          if (element instanceof Element) setTarget(element.closest<HTMLElement>('[data-entry-id]')?.dataset.entryId);
        }}>
          <ContextMenu.Trigger className="okf-explorer-trigger" ref={bindTrigger} tabIndex={-1} onKeyDownCapture={event => {
            if (!(event.target instanceof HTMLElement) || event.target.closest('input')) return;
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              event.preventDefault();
              const box = event.target.getBoundingClientRect();
              event.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom }));
            }
          }}>
            {loading ?? (height > 0 && <Tree ref={tree} data={entries} aria-label={label} height={height} width="100%" rowHeight={26} indent={14}
              className="okf-explorer-scroll" renderRow={OpenRow} openByDefault={false} disableDrag disableDrop disableMultiSelection sensors={[]} accessibility={noDragInstructions}
              disableEdit={entry => entry.renameable === false}
              onActivate={node => { if (node.isLeaf) onOpen(node.data); }}
              onRename={({ node, name }) => operate(() => rename(node.data, name))}
              onToggle={id => { if (!syncing.current) onToggle?.(id, tree.current?.isOpen(id) ?? false); }}>
              {Entry}
            </Tree>)}
          </ContextMenu.Trigger>
          <ContextMenu.Portal className="okf-root" container={menuContainer} style={{ position: 'absolute' }}>
            <ContextMenu.Positioner className="okf-explorer-menu-layer">
              <ContextMenu.Popup className="okf-explorer-menu" aria-label="File actions">
                {menuNode && <ContextMenu.Item onClick={() => {
                  if (menuNode.isInternal) menuNode.open();
                  else onOpen(menuNode.data);
                }}>Open</ContextMenu.Item>}
                <ContextMenu.Item onClick={() => afterMenu(() => startCreate('file', menuNode))}>New File</ContextMenu.Item>
                <ContextMenu.Item onClick={() => afterMenu(() => startCreate('folder', menuNode))}>New Folder</ContextMenu.Item>
                {menuNode && <ContextMenu.Item disabled={!menuNode.isEditable} onClick={() => afterMenu(() => startRename(menuNode))}>Rename</ContextMenu.Item>}
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      </div>
    </div>;
  }
  return { ExplorerTree };
}
export const ExplorerTree = lazy(async () => ({ default: (await loadExplorerTree()).ExplorerTree }));
