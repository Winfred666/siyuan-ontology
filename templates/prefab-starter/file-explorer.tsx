import { ArrowLeft } from 'lucide-react';
import { childPath } from './explorer-tree';
import { MediaFile } from './RemoteMedia';
import { mediaKind } from './http-media';
import { FileSession } from './file-editor';
import { useEffect, useRef, useState } from 'react';
import { RuntimeTree, runtimePath, UnsavedMark } from './runtime-tree';
import './file-explorer.css';

export default function FileExplorer({ runtime, cwd, path = '.', selectedFile, lines, onSelectedFileChange, onLinesChange }: {
  runtime: string; cwd: string; path?: string; selectedFile?: string | null; lines?: number[] | null;
  onSelectedFileChange?: (file: string | null) => void; onLinesChange?: (lines: number[] | null) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const tree = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (selectedFile !== undefined) setSelected(selectedFile || null); }, [selectedFile, lines?.[0], lines?.[1]]);
  const open = (file: string | null) => {
    setSelected(file);
    onLinesChange?.(null);
    onSelectedFileChange?.(file ? runtimePath(file) : null);
  };
  useEffect(() => {
    if (selected && !tree.current?.getClientRects().length) back.current?.focus({ preventScroll: true });
  }, [selected]);
  const kind = selected && mediaKind(selected);
  return <>
    <div className="file-explorer">
    <div className="file-explorer-panes" data-file-open={selected !== null}>
      <div className="file-explorer-tree" ref={tree}><RuntimeTree key={JSON.stringify([runtime, cwd, path])} runtime={runtime} cwd={cwd} path={path} selected={selected} onOpen={open} /></div>
      {selected && <section className="file-explorer-editor" aria-label={kind ? "Media preview" : "File editor"}>
        <button ref={back} type="button" className="workspace-row" onClick={() => { open(null); requestAnimationFrame(() => tree.current?.querySelector<HTMLElement>('[role="tree"]')?.focus({ preventScroll: true })); }}>
          <ArrowLeft size={14} /> Back to files
        </button>
        <h3 title={selected}>{selected} <UnsavedMark runtime={runtime} cwd={cwd} path={selected} /></h3>
        {kind ? <MediaFile key={selected} runtime={runtime} type={kind} title={selected}
          src={selected.startsWith('/') ? selected : childPath(runtimePath(cwd), runtimePath(selected))} />
          : <FileSession key={selected} runtime={runtime} cwd={cwd} path={selected} lines={lines} onLinesChange={onLinesChange} />}
      </section>}
    </div>
  </div></>;
}
