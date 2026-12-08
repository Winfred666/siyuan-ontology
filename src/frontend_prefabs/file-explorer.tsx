import { FileSession } from './file-editor';
import { CodeEditorSkeleton } from './prefab-skeleton';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { RuntimeTree, runtimePath } from './runtime-tree';
import './file-explorer.css';

const vendorURL0 = "https://esm.sh/lucide-react@1.87.0?external=react,react-dom&exports=ArrowLeft";


async function loadFileExplorer() {
  const { ArrowLeft } = await import(vendorURL0) as typeof import('lucide-react');
  function FileExplorer({ runtime, cwd, path = '.', selectedFile, lines, onSelectedFileChange, onLinesChange }: {
    runtime: string; cwd: string; path?: string; selectedFile?: string | null; lines?: number[] | null;
    onSelectedFileChange?: (file: string | null) => void; onLinesChange?: (lines: number[] | null) => void;
  }) {
    const [selected, setSelected] = useState<string | null>(null);
    const tree = useRef<HTMLDivElement>(null);
    const back = useRef<HTMLButtonElement>(null);
    useEffect(() => { if (selectedFile !== undefined) setSelected(selectedFile || null); }, [selectedFile, lines?.[0], lines?.[1]]);
    const open = (file: string) => {
      setSelected(file);
      onLinesChange?.(null);
      onSelectedFileChange?.(runtimePath(file));
    };
    useEffect(() => {
      if (selected && !tree.current?.getClientRects().length) back.current?.focus({ preventScroll: true });
    }, [selected]);
    return <>
      <div className="file-explorer">
      <div className="file-explorer-panes" data-file-open={selected !== null}>
        <div className="file-explorer-tree" ref={tree}><RuntimeTree key={JSON.stringify([runtime, cwd, path])} runtime={runtime} cwd={cwd} path={path} selected={selected} onOpen={open} /></div>
        {selected && <section className="file-explorer-editor" aria-label="File editor">
          <button ref={back} type="button" className="workspace-row" onClick={() => { setSelected(null); onLinesChange?.(null); onSelectedFileChange?.(null); requestAnimationFrame(() => tree.current?.querySelector<HTMLElement>('[role="tree"]')?.focus({ preventScroll: true })); }}>
            <ArrowLeft size={14} /> Back to files
          </button>
          <h3 title={selected}>{selected}</h3>
          <Suspense fallback={<CodeEditorSkeleton />}><FileSession key={selected} runtime={runtime} cwd={cwd} path={selected} lines={lines} onLinesChange={onLinesChange} /></Suspense>
        </section>}
      </div>
    </div></>;
  }
  return { default: FileExplorer };
}
export default lazy(loadFileExplorer);
