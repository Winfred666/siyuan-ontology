import assert from 'node:assert/strict';
import test from 'node:test';
import { readCheckouts } from './runtime-prefab-model.ts';
import { fileDraft, hasFileDraft, retainDraft, subscribeDrafts } from './file-drafts.ts';

test('original checkout lists keep runtime/cwd pairs and empty workspace behavior', () => {
  assert.deepEqual(readCheckouts([{ runtime: 'mac', cwd: '/a' }, { runtime: 'remote', cwd: '/b' }]),
    [{ runtime: 'mac', cwd: '/a' }, { runtime: 'remote', cwd: '/b' }]);
  assert.deepEqual(readCheckouts([]), []);
  for (const value of [null, {}, [null], [{ runtime: 'mac', cwd: '.' }]]) assert.throws(() => readCheckouts(value));
});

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
