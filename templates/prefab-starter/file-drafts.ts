import { absolutePath } from "./media-url";

export interface TextDraft { etag: string; text: string; working: string }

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

export const draftKey = (runtime: string, cwd: string, path: string) => runtime + ":" + absolutePath(cwd, path);

export function hasFileDraft(runtime: string, cwd: string, path: string) {
  const target = draftKey(runtime, cwd, path);
  const prefix = target.endsWith('/') ? target : target + '/';
  return [...inlineDrafts.keys()].some(key => key === target || key.startsWith(prefix));
}
