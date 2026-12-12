import CodeEditor from './code-input';
import { CodeEditorSkeleton } from './prefab-skeleton';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { readFile, writeFile } from './runtime-files';
import { errorMessage } from './runtime-files';
import type { TextDraft } from './file-drafts';
import { fileDraft, retainDraft, subscribeDrafts } from './file-drafts';


interface FileSessionProps {
  runtime: string;
  cwd: string;
  path: string;
  lines?: number[] | null;
  onLinesChange?: (lines: number[]) => void;
}

export function FileSession({ runtime, cwd, path, lines, onLinesChange }: FileSessionProps) {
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
    readFile(runtime, cwd, path, ctl.signal).then(text => {
      if (!ctl.signal.aborted) setLoaded({ key, draft: { path, text, working: text } });
    }, (err: unknown) => { if (!ctl.signal.aborted) setError(errorMessage(err)); });
    return () => ctl.abort();
  }, [runtime, cwd, key, needsRead, path]);
  const dirty = draft && draft.text !== draft.working;
  async function save() {
    if (!dirty || saving) return;
    setSaving(true); setError('');
    try {
      await writeFile(runtime, cwd, path, draft.working, draft.text);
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
  const session = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.shiftKey || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's' ||
          !session.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) void save();
    };
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  });
  return <section ref={session} className="file-session">
    {error && <p role="alert">{error}</p>}
    {draft ? <CodeEditor path={path} value={draft.working} onChange={onChange} saving={saving} lines={lines} onLinesChange={onLinesChange} />
      : !error && <CodeEditorSkeleton />}
  </section>;
}
