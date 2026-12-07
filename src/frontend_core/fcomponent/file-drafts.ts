export interface TextDraft { path: string; text: string; working: string }

const inlineDrafts = new Map<string, TextDraft>();
const draftListeners = new Set<() => void>();

export function subscribeDrafts(listener: () => void) {
  draftListeners.add(listener);
  return () => { draftListeners.delete(listener); };
}

export function retainDraft(key: string, draft: TextDraft) {
  if (draft.working === draft.text) inlineDrafts.delete(key);
  else inlineDrafts.set(key, draft);
  draftListeners.forEach(listener => listener());
}

export const fileDraft = (key: string) => inlineDrafts.get(key);

function absolute(cwd: string, path: string) {
  const parts: string[] = [];
  for (const part of (path.startsWith('/') ? path : cwd + '/' + path).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return '/' + parts.join('/');
}

export function hasFileDraft(runtime: string, cwd: string, path: string) {
  const target = absolute(cwd, path);
  return [...inlineDrafts.keys()].some(key => {
    const [host, directory, file] = JSON.parse(key) as [string, string, string];
    const source = absolute(directory, file);
    return host === runtime && (source === target || source.startsWith(target + '/'));
  });
}
