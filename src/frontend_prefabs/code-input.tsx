import { useEffect, useRef, useState } from 'react';
import { errorMessage } from './runtime-files';
import type { EditorView, Extension } from '@uiw/react-codemirror';
import { lazy } from 'react';

const vendorURL0 = "https://esm.sh/@uiw/react-codemirror@4.25.12?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL1 = "https://esm.sh/@codemirror/language@6.13.1?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL2 = "https://esm.sh/@lezer/highlight@1.2.5?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL3 = "https://esm.sh/@codemirror/lang-yaml@6.1.3?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL4 = "https://esm.sh/@codemirror/lang-javascript@6.2.5?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL5 = "https://esm.sh/@codemirror/lang-python@6.2.1?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL6 = "https://esm.sh/@codemirror/lang-json@6.0.2?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL7 = "https://esm.sh/@codemirror/lang-css@6.3.1?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";
const vendorURL8 = "https://esm.sh/@codemirror/lang-markdown@6.5.2?external=react,react-dom&deps=@codemirror/state@6.7.6,@codemirror/view@6.44.2,@codemirror/language@6.13.1";

interface CodeEditorProps {
  path: string;
  value: string;
  onChange: (value: string) => void;
  saving: boolean;
  lines?: number[] | null;
  onLinesChange?: (lines: number[]) => void;
}

export async function loadCodeEditor() {
  const { default: CodeMirror, color, Compartment, defaultLightThemeOption, EditorView, oneDarkHighlightStyle, oneDarkTheme, Transaction, ViewPlugin } = await import(vendorURL0) as typeof import('@uiw/react-codemirror');
  const { defaultHighlightStyle, HighlightStyle, syntaxHighlighting } = await import(vendorURL1) as typeof import('@codemirror/language');
  const { tags } = await import(vendorURL2) as typeof import('@lezer/highlight');
  const { yaml, yamlLanguage } = await import(vendorURL3) as typeof import('@codemirror/lang-yaml');
  const lightHighlighting = [syntaxHighlighting(defaultHighlightStyle), syntaxHighlighting(HighlightStyle.define([
    { tag: tags.content, color: '#164' },
  ], { scope: yamlLanguage }))];

  const darkHighlighting = [syntaxHighlighting(oneDarkHighlightStyle), syntaxHighlighting(HighlightStyle.define([
    { tag: tags.definition(tags.propertyName), color: color.malibu },
    { tag: tags.content, color: color.sage },
  ], { scope: yamlLanguage }))];

  function editorTheme() {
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

  async function languageFor(path: string) {
    const ext = path.split('.').pop()!.toLowerCase();
    if (['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx'].includes(ext)) return (await (import(vendorURL4) as Promise<typeof import('@codemirror/lang-javascript')>)).javascript({ typescript: ['ts', 'tsx'].includes(ext), jsx: ['jsx', 'tsx'].includes(ext) });
    if (ext === 'py') return (await (import(vendorURL5) as Promise<typeof import('@codemirror/lang-python')>)).python();
    if (ext === 'json') return (await (import(vendorURL6) as Promise<typeof import('@codemirror/lang-json')>)).json();
    if (['yaml', 'yml'].includes(ext)) return yaml();
    if (ext === 'css') return (await (import(vendorURL7) as Promise<typeof import('@codemirror/lang-css')>)).css();
    if (ext === 'md') return (await (import(vendorURL8) as Promise<typeof import('@codemirror/lang-markdown')>)).markdown();
    return [];
  }

  function selectedLines(view: EditorView) {
    const { from, to } = view.state.selection.main;
    return [view.state.doc.lineAt(from).number, view.state.doc.lineAt(to).number];
  }

  function revealLines(view: EditorView, lines?: number[] | null) {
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

  function CodeEditor({ path, value, onChange, saving, lines, onLinesChange }: CodeEditorProps) {
    const [extensions, setExtensions] = useState<Extension[]>([EditorView.lineWrapping]);
    const [error, setError] = useState('');
    const editor = useRef<EditorView | null>(null);
    useEffect(() => { if (editor.current) revealLines(editor.current, lines); }, [lines?.[0], lines?.[1]]);
    useEffect(() => {
      let active = true;
      languageFor(path).then(language => { if (active) setExtensions([EditorView.lineWrapping, editorTheme(), language]); }, (err: unknown) => { if (active) setError(errorMessage(err)); });
      return () => { active = false; };
    }, [path]);
    return <>{error && <p role="alert">{error}</p>}<CodeMirror className="code-editor" value={value} onChange={onChange} extensions={extensions}
      onUpdate={update => { if (update.selectionSet && update.view.hasFocus && !update.transactions.some(transaction => transaction.isUserEvent('select.host'))) {
        onLinesChange?.(selectedLines(update.view));
      } }}
      onCreateEditor={view => { editor.current = view; revealLines(view, lines); }}
      theme="none" height="100%" editable={!saving} aria-label={`Source: ${path}`} basicSetup={{ foldGutter: false, highlightActiveLine: true }} /></>;
  }
  return { default: CodeEditor, editorTheme, languageFor, selectedLines, revealLines };
}
export default lazy(loadCodeEditor);
