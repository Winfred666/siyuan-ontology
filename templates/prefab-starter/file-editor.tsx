import CodeEditor from './code-input';
import { CodeEditorSkeleton } from './prefab-skeleton';
import { useState, useSyncExternalStore } from 'react';
import useSWR from 'swr';
import { useVisibleReads } from './visible-reads';
import { readFile, writeFile, errorMessage } from './runtime-files';
import { draftKey, fileDraft, retainDraft, subscribeDrafts } from './file-drafts';

interface FileSessionProps {
  runtime: string;
  cwd: string;
  path: string;
  lines?: number[] | null;
  onLinesChange?: (lines: number[]) => void;
}

export function FileSession({ runtime, cwd, path, lines, onLinesChange }: FileSessionProps) {
  const key = draftKey(runtime, cwd, path);
  const { ref, options } = useVisibleReads();
  const { data, error: readError, mutate } = useSWR(key, () => readFile(runtime, cwd, path), { ...options, dedupingInterval: 0 });
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const retained = useSyncExternalStore(subscribeDrafts, () => fileDraft(key), () => undefined);
  const draft = retained ?? (data && { ...data, working: data.text });
  const error = saveError || (readError && errorMessage(readError));
  async function save() {
    if (!retained || saving) return;
    setSaving(true); setSaveError('');
    try {
      const etag = await writeFile(runtime, cwd, path, retained.working, retained.etag);
      void mutate({ etag, text: retained.working });
      const latest = fileDraft(key);
      if (latest && latest.etag === retained.etag) retainDraft(key, { ...latest, etag, text: retained.working });
    }
    catch (err) { setSaveError(errorMessage(err)); }
    finally { setSaving(false); }
  }
  const onChange = (working: string) => {
    if (!draft) return;
    if (working === draft.text) setSaveError('');
    retainDraft(key, { ...draft, working });
  };
  return <section ref={ref} className="file-session" onKeyDownCapture={event => {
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
