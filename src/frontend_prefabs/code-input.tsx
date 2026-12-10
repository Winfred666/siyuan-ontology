import { useEffect, useMemo, useRef } from 'react';
import CodeMirror, { color, Compartment, defaultLightThemeOption, EditorView, oneDarkHighlightStyle, oneDarkTheme, Transaction, ViewPlugin } from '@uiw/react-codemirror';
import { defaultHighlightStyle, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { yaml, yamlLanguage } from '@codemirror/lang-yaml';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { css } from '@codemirror/lang-css';
import { markdown } from '@codemirror/lang-markdown';

interface CodeEditorProps {
  path: string;
  value: string;
  onChange: (value: string) => void;
  saving: boolean;
  lines?: number[] | null;
  onLinesChange?: (lines: number[]) => void;
}

const lightHighlighting = [syntaxHighlighting(defaultHighlightStyle), syntaxHighlighting(HighlightStyle.define([
  { tag: tags.content, color: '#164' },
], { scope: yamlLanguage }))];
const darkHighlighting = [syntaxHighlighting(oneDarkHighlightStyle), syntaxHighlighting(HighlightStyle.define([
  { tag: tags.definition(tags.propertyName), color: color.malibu },
  { tag: tags.content, color: color.sage },
], { scope: yamlLanguage }))];

export function editorTheme() {
  const root = document.documentElement;
  const theme = new Compartment();
  const current = () => root.dataset.themeMode === 'dark' ? [oneDarkTheme, darkHighlighting] : [defaultLightThemeOption, lightHighlighting];
  return [theme.of(current()), ViewPlugin.define(view => {
    const update = () => view.dispatch({ effects: theme.reconfigure(current()) });
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme-mode'] });
    return { destroy: () => observer.disconnect() };
  })];
}

export function languageFor(path: string) {
  const ext = path.split('.').pop()!.toLowerCase();
  if (['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx'].includes(ext)) return javascript({ typescript: ['ts', 'tsx'].includes(ext), jsx: ['jsx', 'tsx'].includes(ext) });
  if (ext === 'py') return python();
  if (ext === 'json') return json();
  if (['yaml', 'yml'].includes(ext)) return yaml();
  if (ext === 'css') return css();
  if (ext === 'md') return markdown();
  return [];
}

export function selectedLines(view: EditorView) {
  const { from, to } = view.state.selection.main;
  return [view.state.doc.lineAt(from).number, view.state.doc.lineAt(to).number];
}

export function revealLines(view: EditorView, lines?: number[] | null) {
  if (!lines?.length) return;
  const clamp = (line: number) => Math.max(1, Math.min(view.state.doc.lines, line));
  const first = view.state.doc.line(clamp(lines[0]));
  const last = view.state.doc.line(clamp(lines[1] ?? lines[0]));
  view.dispatch({
    selection: { anchor: first.from, head: last.to },
    annotations: Transaction.userEvent.of('select.host'),
    effects: EditorView.scrollIntoView(first.from, { y: 'center' }),
  });
}

export default function CodeEditor({ path, value, onChange, saving, lines, onLinesChange }: CodeEditorProps) {
  const extensions = useMemo(() => [EditorView.lineWrapping, editorTheme(), languageFor(path)], [path]);
  const editor = useRef<EditorView | null>(null);
  useEffect(() => { if (editor.current) revealLines(editor.current, lines); }, [lines?.[0], lines?.[1]]);
  return <CodeMirror className="code-editor" value={value} onChange={onChange} extensions={extensions}
    onUpdate={update => { if (update.selectionSet && update.view.hasFocus && !update.transactions.some(transaction => transaction.isUserEvent('select.host'))) {
      onLinesChange?.(selectedLines(update.view));
    } }}
    onCreateEditor={view => { editor.current = view; revealLines(view, lines); }}
    theme="none" height="100%" editable={!saving} aria-label={`Source: ${path}`} basicSetup={{ foldGutter: false, highlightActiveLine: true }} />;
}
