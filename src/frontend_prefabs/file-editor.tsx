import { CodeEditorSkeleton } from './prefab-skeleton';
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from './prefab-controls';
import { useRuntimeHost } from '../frontend_core/fcomponent/runtime-host';
import { readFile, writeFile } from './runtime-files';
import { errorMessage } from './runtime-files';
import type { TextDraft } from './file-drafts';
import { fileDraft, retainDraft, subscribeDrafts } from './file-drafts';

const CodeEditor = lazy(() => import('./code-input'));

interface FileSessionProps {
  runtime: string;
  cwd: string;
  path: string;
  lines?: number[] | null;
  onLinesChange?: (lines: number[]) => void;
}

export function FileSession({ runtime, cwd, path, lines, onLinesChange }: FileSessionProps) {
  const host = useRuntimeHost();
  const key = JSON.stringify([runtime, cwd, path]);
  const [loaded, setLoaded] = useState<{ key: string; draft: TextDraft } | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const retained = useSyncExternalStore(subscribeDrafts, () => fileDraft(key), () => undefined);
  const draft = retained ?? (loaded?.key === key ? loaded.draft : null);
  const needsRead = !retained;
  useEffect(() => {
    if (!needsRead) return;
    const ctl = new AbortController();
    setError('');
    readFile(host, runtime, cwd, path, ctl.signal).then(text => {
      if (!ctl.signal.aborted) setLoaded({ key, draft: { path, text, working: text } });
    }, (err: unknown) => { if (!ctl.signal.aborted) setError(errorMessage(err)); });
    return () => ctl.abort();
  }, [runtime, cwd, key, needsRead, path]);
  const dirty = draft && draft.text !== draft.working;
  async function save() {
    if (!dirty || saving) return;
    setSaving(true); setError('');
    try {
      await writeFile(host, runtime, cwd, path, draft.working, draft.text);
      setLoaded({ key, draft: { ...draft, text: draft.working } });
      const latest = fileDraft(key);
      if (latest && latest.text === draft.text) retainDraft(key, { ...latest, text: draft.working });
    }
    catch (err) { setError(errorMessage(err)); }
    finally { setSaving(false); }
  }
  const onChange = (working: string) => {
    if (!draft) return;
    const next = { ...draft, working };
    if (next.text === working) setLoaded({ key, draft: next });
    retainDraft(key, next);
  };
  return <section className="file-session" onKeyDownCapture={event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); event.stopPropagation(); void save(); }
  }}>
    {error && <p role="alert">{error}</p>}
    {draft ? <><Suspense fallback={<CodeEditorSkeleton />}><CodeEditor path={path} value={draft.working} onChange={onChange} saving={saving} lines={lines} onLinesChange={onLinesChange} /></Suspense>
      <footer><Button disabled={saving || !dirty} onClick={save}>{saving ? 'Saving…' : 'Save'}</Button></footer></> : !error && <CodeEditorSkeleton />}
  </section>;
}
