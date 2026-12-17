import { ChevronDown, ChevronRight } from 'lucide-react';
import { ContextMenu } from '@base-ui/react/context-menu';
import { TouchSensor, type SensorProps } from '@dnd-kit/core';
import { Tree } from 'react-arborist';
import type { NodeRendererProps, RowRendererProps, TreeApi } from 'react-arborist';
import { useCallback, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FileIcon } from './file-icon';
import { errorMessage } from './runtime-files';
import './explorer-tree.css';


export type ExplorerEntry = {
  id: string;
  path: string;
  name: string;
  uri?: string;
  children?: ExplorerEntry[];
  marker?: ReactNode;
  renameable?: boolean;
};
export type CreateKind = 'file' | 'folder';
export const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/'))) || (path.startsWith('/') ? '/' : '');
export const childPath = (parent: string, name: string) => parent === '/' ? '/' + name : [parent, name].filter(Boolean).join('/');
export const atOrBelow = (path: string, parent: string) => path === parent || path.startsWith(parent === '/' ? '/' : parent + '/');

class FileDragSensor {
  static activators = [{ eventName: 'onDragStart' as const, handler: () => true }];
  autoScrollEnabled = false;

  constructor({ event, onStart, onMove, onEnd, onCancel }: SensorProps<object>) {
    const source = event.target as HTMLElement;
    const tree = source.closest<HTMLElement>('[role="tree"]')!;
    const drag = new AbortController();
    const options = { signal: drag.signal };
    const point = (e: DragEvent) => ({ x: e.clientX, y: e.clientY });
    tree.dataset.fileDrag = '';
    drag.signal.onabort = () => { delete tree.dataset.fileDrag; };
    tree.addEventListener('dragover', e => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      onMove(point(e));
    }, options);
    tree.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      drag.abort();
      requestAnimationFrame(onEnd);
    }, options);
    source.addEventListener('dragend', () => { drag.abort(); onCancel(); }, options);
    onStart(point(event as DragEvent));
  }
}

const sensors = [
  { sensor: FileDragSensor, options: {} },
  { sensor: TouchSensor, options: { activationConstraint: { delay: 250, tolerance: 5 } } },
];

function Row({ node, attrs, innerRef, children }: RowRendererProps<ExplorerEntry>) {
  const uri = node.data.uri;
  return <div {...attrs} ref={innerRef} data-entry-id={node.id} aria-expanded={node.isInternal ? node.isOpen : undefined}
    onDragStart={event => {
      if (node.isEditing || !node.isDraggable) return;
      event.stopPropagation();
      if (uri) {
        event.dataTransfer.setData('text/uri-list', uri);
        event.dataTransfer.setData('text/plain', uri);
        const link = event.currentTarget.ownerDocument.createElement('a');
        link.href = uri;
        link.textContent = node.data.name;
        event.dataTransfer.setData('text/html', link.outerHTML);
      }
      attrs.onDragStart?.(event);
    }}
    onFocus={event => event.stopPropagation()}
    onClick={event => {
      if (node.isEditing) return;
      if (node.isLeaf) node.handleClick(event);
      else node.select();
    }}>{children}</div>;
}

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

function Entry({ node, style, dragHandle }: NodeRendererProps<ExplorerEntry>) {
  const Arrow = node.isOpen ? ChevronDown : ChevronRight;
  return <div ref={dragHandle} data-drop={node.willReceiveDrop} className="ontology-explorer-entry" style={style} title={node.data.name}
    draggable={node.isDraggable && !node.isEditing}
    onClick={() => { if (node.isInternal && !node.isEditing) node.toggle(); }}>
    <span className="ontology-explorer-arrow" aria-hidden="true">{node.isInternal && <Arrow size={14} />}</span>
    <FileIcon path={node.data.name} folder={node.isInternal ? node.isOpen ? 'open' : 'closed' : undefined} />
    {node.isEditing ? <NameInput node={node} /> : <span className="ontology-explorer-name">{node.data.name}</span>}
    {node.data.marker}
  </div>;
}

export function ExplorerTree({ entries, label, onOpen, selected, revealed, onToggle,
  rootPath, create, move, remove, loadError, loading }: {
  entries: ExplorerEntry[];
  label: string;
  onOpen: (entry: ExplorerEntry) => void;
  selected?: string;
  revealed?: string[];
  onToggle?: (id: string, open: boolean) => void;
  rootPath: string;
  create: (kind: CreateKind, directory: string, name: string) => Promise<void>;
  move: (entry: ExplorerEntry, directory: string, name?: string) => Promise<void>;
  remove: (entry: ExplorerEntry) => Promise<void>;
  loadError?: string;
  loading?: ReactNode;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLDivElement>(null);
  const menuContainer = useRef<HTMLElement>(null);
  const bindTrigger = useCallback((element: HTMLDivElement | null) => {
    trigger.current = element;
    menuContainer.current = element?.closest<HTMLElement>('.ontology-root') ?? null;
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
  return <div className="ontology-explorer-tree nodrag nopan nowheel">
    {newEntry && <form className="ontology-explorer-create" title={newEntry.directory || label} onSubmit={finishCreate} key={newEntry.kind + newEntry.directory} onKeyDown={event => {
      if (event.key === 'Escape' && !busy) { event.preventDefault(); setNewEntry(undefined); trigger.current?.focus(); }
    }}>
      <input autoFocus required aria-label={newEntry.kind === 'file' ? 'New file name' : 'New folder name'} name="name"
        placeholder={newEntry.kind === 'file' ? 'File name' : 'Folder name'} readOnly={busy} />
      <button type="submit" disabled={busy}>Create</button>
      <button type="button" disabled={busy} onClick={() => { setNewEntry(undefined); trigger.current?.focus(); }}>Cancel</button>
    </form>}
    {(error || loadError) && <p className="ontology-explorer-error" role="alert">{error || loadError}</p>}
    <div className="ontology-explorer-viewport" ref={pane}>
      <ContextMenu.Root disabled={busy} onOpenChange={(open, details) => {
        if (!open) return;
        const element = details.event.target;
        if (element instanceof Element) setTarget(element.closest<HTMLElement>('[data-entry-id]')?.dataset.entryId);
      }}>
        {/* Base UI stops touchstart. A lone touchend makes SiYuan treat a tap as a long press. */}
        <ContextMenu.Trigger className="ontology-explorer-trigger" ref={bindTrigger} tabIndex={-1}
          onTouchEnd={event => event.stopPropagation()} onKeyDownCapture={event => {
          if (!(event.target instanceof HTMLElement) || event.target.closest('input')) return;
          if (event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyC') {
            const id = event.target.dataset.entryId;
            const uri = (id ? tree.current?.get(id) : tree.current?.focusedNode)?.data.uri;
            if (!uri) return;
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) void navigator.clipboard.writeText(uri).catch(cause => setError(errorMessage(cause)));
            return;
          }
          if (event.key === 'Delete' && tree.current?.focusedNode) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) void tree.current.delete(tree.current.focusedNode);
          }
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault();
            const box = event.target.getBoundingClientRect();
            event.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom }));
          }
        }}>
          {loading ?? (height > 0 && <Tree ref={tree} data={entries} aria-label={label} height={height} width="100%" rowHeight={26} indent={14}
            className="ontology-explorer-scroll" renderRow={Row} openByDefault={false} disableMultiSelection
            sensors={sensors} disableDrag={busy} disableDrop={({ parentNode, dragNodes }) => parentNode.id === dragNodes[0]?.parent?.id}
            disableEdit={entry => entry.renameable === false}
            onActivate={node => { if (node.isLeaf) onOpen(node.data); }}
            onDelete={({ nodes }) => {
              if (nodes.length === 1 && !busyRef.current) return operate(() => remove(nodes[0].data)).catch(() => {});
            }}
            onMove={({ dragNodes: [node], parentNode }) =>
              operate(() => move(node.data, parentNode?.data.path ?? rootPath)).catch(() => {})}
            onRename={({ node, name }) => operate(() => move(node.data, parentPath(node.data.path) || rootPath, name))}
            onToggle={id => { if (!syncing.current) onToggle?.(id, tree.current?.isOpen(id) ?? false); }}>
            {Entry}
          </Tree>)}
        </ContextMenu.Trigger>
        <ContextMenu.Portal className="ontology-root" container={menuContainer} style={{ position: 'absolute' }}>
          <ContextMenu.Positioner className="ontology-explorer-menu-layer">
            <ContextMenu.Popup className="ontology-explorer-menu" aria-label="File actions">
              {menuNode && <ContextMenu.Item onClick={() => {
                if (menuNode.isInternal) menuNode.open();
                else onOpen(menuNode.data);
              }}>Open</ContextMenu.Item>}
              <ContextMenu.Item onClick={() => afterMenu(() => startCreate('file', menuNode))}>New File</ContextMenu.Item>
              <ContextMenu.Item onClick={() => afterMenu(() => startCreate('folder', menuNode))}>New Folder</ContextMenu.Item>
              {menuNode && <ContextMenu.Item disabled={!menuNode.isEditable} onClick={() => afterMenu(() => startRename(menuNode))}>Rename</ContextMenu.Item>}
              {menuNode && <ContextMenu.Item onClick={() => afterMenu(() => void menuNode.tree.delete(menuNode))}>Delete</ContextMenu.Item>}
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    </div>
  </div>;
}
