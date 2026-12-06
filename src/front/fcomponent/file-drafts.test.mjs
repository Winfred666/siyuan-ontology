import assert from 'node:assert/strict';
import test from 'node:test';
import { fileDraft, hasFileDraft, retainDraft, subscribeDrafts } from './file-drafts.ts';

test('original dirty file drafts survive session unmount, prevent folder rename and clear after save', () => {
  const key = JSON.stringify(['mac', '/repo', 'nested/a.txt']);
  let changes = 0;
  const unsubscribe = subscribeDrafts(() => changes++);
  retainDraft(key, { path: 'nested/a.txt', text: 'original', working: 'edited' });
  assert.equal(fileDraft(key).working, 'edited');
  assert.equal(hasFileDraft('mac', '/repo/nested', '.'), true);
  assert.equal(hasFileDraft('remote', '/repo', 'nested'), false);
  retainDraft(key, { path: 'nested/a.txt', text: 'edited', working: 'edited' });
  assert.equal(hasFileDraft('mac', '/repo', 'nested'), false);
  assert.equal(fileDraft(key), undefined);
  assert.equal(changes, 2);
  unsubscribe();
});
