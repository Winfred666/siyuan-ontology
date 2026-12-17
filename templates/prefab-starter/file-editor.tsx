import CodeEditor from './code-input';
import { CodeEditorSkeleton } from './prefab-skeleton';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { readFile, writeFile, errorMessage } from './runtime-files';
import { type TextDraft, draftKey, fileDraft, retainDraft, subscribeDrafts } from './file-drafts';

interface FileSessionProps {
  runtime: string;
  cwd: string;
  path: string;
  lines?: number[] | null;
  onLinesChange?: (lines: number[]) => void;
}

export function FileSession({ runtime, cwd, path, lines, onLinesChange }: FileSessionProps) {
  const key = draftKey(runtime, cwd, path);
  const [loaded, setLoaded] = useState<TextDraft | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const retained = useSyncExternalStore(subscribeDrafts, () => fileDraft(key), () => undefined);
  const draft = retained ?? loaded;
  const needsRead = !retained;
  useEffect(() => {
    if (!needsRead) return;
    const ctl = new AbortController();
    setError('');
    readFile(runtime, cwd, path, ctl.signal).then(({ text, etag }) => {
      if (!ctl.signal.aborted) setLoaded({ etag, text, working: text });
    }, (err: unknown) => { if (!ctl.signal.aborted) setError(errorMessage(err)); });
    return () => ctl.abort();
  }, [runtime, cwd, key, needsRead, path]);
  async function save() {
    if (!retained || saving) return;
    setSaving(true); setError('');
    try {
      const etag = await writeFile(runtime, cwd, path, retained.working, retained.etag);
      setLoaded({ ...retained, etag, text: retained.working });
      const latest = fileDraft(key);
      if (latest && latest.etag === retained.etag) retainDraft(key, { ...latest, etag, text: retained.working });
    }
    catch (err) { setError(errorMessage(err)); }
    finally { setSaving(false); }
  }
  const onChange = (working: string) => {
    if (!draft) return;
    const next = { ...draft, working };
    if (next.text === working) setLoaded(next);
    retainDraft(key, next);
  };
  return <section className="file-session" onKeyDownCapture={event => {
    if (event.shiftKey || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) void save();
  }}>
    {error && <p role="alert">{error}</p>}
    {draft ? <CodeEditor path={path} value={draft.working} onChange={onChange} saving={saving} lines={lines} onLinesChange={onLinesChange} />
      : !error && <CodeEditorSkeleton />}
  </section>;
}
