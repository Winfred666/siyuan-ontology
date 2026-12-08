import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { EditorView } from '@uiw/react-codemirror';
import type { MergeView } from '@codemirror/merge';
import { errorMessage } from './runtime-files';
import { loadCodeEditor } from './code-input';
import type { Workspace } from './workspace';
import { lazy } from 'react';

const vendorURL0 = "https://esm.sh/@uiw/react-codemirror@4.25.12?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL1 = "https://esm.sh/@codemirror/merge@6.13.0?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";

type Contents = Awaited<ReturnType<Workspace['fileDiffContents']>>;
const collapseUnchanged = { margin: 3, minSize: 4 };
const splitMinWidth = 640;
export function patchMetadata(patch: string) {
  const metadata: string[] = [];
  for (const line of patch.split(/\n@@/)[0].split('\n')) {
    if (/^(old mode|new mode|new file mode|deleted file mode) /.test(line)) metadata.push(line);
    else if (line.startsWith('Binary files ')) metadata.push('Binary file');
  }
  return metadata;
}

async function loadDiffView() {
  const { EditorState, EditorView, lineNumbers, minimalSetup } = await import(vendorURL0) as typeof import('@uiw/react-codemirror');
  const { MergeView, unifiedMergeView } = await import(vendorURL1) as typeof import('@codemirror/merge');
  const { editorTheme, languageFor, selectedLines, revealLines } = await loadCodeEditor();
  function DiffBody({ path, original, modified, lines, onLinesChange }: Contents & { path: string; lines?: number[] | null; onLinesChange?: (lines: number[]) => void }) {
    const host = useRef<HTMLDivElement>(null);
    const editor = useRef<EditorView | undefined>(undefined);
    const desiredLines = useRef(lines);
    desiredLines.current = lines;
    useEffect(() => { if (editor.current) revealLines(editor.current, lines); }, [lines?.[0], lines?.[1]]);
    const [error, setError] = useState('');
    const publishLines = useRef(onLinesChange);
    publishLines.current = onLinesChange;
    useEffect(() => {
      const parent = host.current;
      if (!parent) return;
      let active = true;
      let observer: ResizeObserver | undefined;
      let view: MergeView | EditorView | undefined;
      let split: boolean | undefined;
      languageFor(path).then(language => {
        if (!active) return;
        const common = [
          minimalSetup({ history: false, historyKeymap: false }),
          editorTheme(),
          lineNumbers(), EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.lineWrapping, language,
        ];
        const publish = (editor: EditorView) => publishLines.current?.(selectedLines(editor));
        const selection = [
          EditorView.updateListener.of(update => { if (update.selectionSet && update.view.hasFocus && !update.transactions.some(transaction => transaction.isUserEvent('select.host'))) publish(update.view); }),
          EditorView.domEventHandlers({ mouseup: (_event, editor) => { publish(editor); } }),
        ];
        const label = (name: string) => EditorView.contentAttributes.of({ 'aria-label': name, tabindex: '0' });
        const render = (width: number) => {
          const next = width >= splitMinWidth;
          if (next === split) return;
          const selected = view instanceof MergeView ? view.b.state.selection : view?.state.selection;
          split = next;
          view?.destroy();
          view = split ? new MergeView({
            parent, collapseUnchanged,
            a: { doc: original, extensions: [...common, label('Original file')] },
            b: { doc: modified, selection: selected, extensions: [...common, ...selection, label('Modified file')] },
          }) : new EditorView({
            parent, doc: modified, selection: selected,
            extensions: [...common, ...selection, label('Unified file diff'), unifiedMergeView({
              original, collapseUnchanged, mergeControls: false,
            })],
          });
          editor.current = view instanceof MergeView ? view.b : view;
          if (!selected) revealLines(editor.current, desiredLines.current);
        };
        render(parent.clientWidth);
        observer = new ResizeObserver(([entry]) => { if (entry.contentRect.width > 0) render(entry.contentRect.width); });
        observer.observe(parent);
      }).catch((err: unknown) => { if (active) setError(errorMessage(err)); });
      return () => {
        active = false;
        observer?.disconnect();
        view?.destroy();
      };
    }, [path, original, modified]);
    return error ? <p role="alert">{error}</p> : <div className="scm-diff-body" ref={host} />;
  }

  function DiffView({ metadata = [], heading, path, contents, children, lines, onLinesChange }: {
    lines?: number[] | null; onLinesChange?: (lines: number[]) => void;
    metadata?: string[]; heading: ReactNode; path: string; contents?: Contents; children?: ReactNode;
  }) {
    const changed = contents && contents.original !== contents.modified;
    return <>
      <div className="scm-file-bar">
        {heading}
        {metadata.length > 0 && <div className="scm-file-meta">{metadata.join(' · ')}</div>}
      </div>
      {children ?? (changed ? <DiffBody onLinesChange={onLinesChange} lines={lines} path={path} {...contents} /> : metadata.length === 0 && <p>No text changes.</p>)}
    </>;
  }
  return { DiffView };
}
export const DiffView = lazy(async () => ({ default: (await loadDiffView()).DiffView }));
