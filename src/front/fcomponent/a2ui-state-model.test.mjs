import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeNodeState, persistNodeState, restoreNodeState } from './a2ui-state-model.ts';
import { writeData } from './a2ui-model.ts';

test('native state overrides initial defaults recursively without deleting new defaults or mutating inputs', () => {
  const defaults = { input: 'initial', result: { stdout: '', stderr: '', status: 'idle', progress: 0 }, added: true };
  const saved = { input: 'saved', result: { stdout: 'previous output', exit_code: 0 }, list: ['one'], nullable: null };
  const merged = mergeNodeState(defaults, restoreNodeState(saved));
  assert.deepEqual(merged, { input: 'saved', result: { stdout: 'previous output', stderr: '', status: 'idle', progress: 0, exit_code: 0 }, added: true, list: ['one'], nullable: null });
  assert.equal(defaults.input, 'initial');
  assert.equal(saved.result.stdout, 'previous output');
  assert.deepEqual(mergeNodeState(defaults, restoreNodeState(null)), defaults);
});

test('each surface reads the host-owned node overrides while retaining its untouched document defaults', () => {
  const overrides = writeData({}, '/input', 'shared persisted value');
  assert.deepEqual(mergeNodeState({ input: 'first', label: 'one' }, overrides), { input: 'shared persisted value', label: 'one' });
  assert.deepEqual(mergeNodeState({ input: 'second', label: 'two' }, overrides), { input: 'shared persisted value', label: 'two' });
});

test('rehydration clears running flags and command status without discarding previous output', () => {
  const saved = { running: true, nested: [{ running: true }], result: { stdout: 'partial', status: 'running', progress: 0.4, exit_code: null } };
  assert.deepEqual(restoreNodeState(saved), { running: false, nested: [{ running: false }], result: { stdout: 'partial', status: 'idle', progress: 0, exit_code: null } });
  assert.equal(saved.running, true);
  assert.equal(saved.result.status, 'running');
  for (const value of [[], 'bad', { bad: undefined }, { bad: NaN }, { bad: () => {} }]) assert.throws(() => restoreNodeState(value));
});

test('only stored output is capped to 16 KiB per stream, at complete UTF-8 character boundaries', () => {
  const state = { input: 'user input', result: { stdout: '界'.repeat(6000), stderr: 'x'.repeat(20000), status: 'success' } };
  const stored = persistNodeState(state);
  assert.ok(new TextEncoder().encode(stored.result.stdout).length <= 16384);
  assert.equal(new TextEncoder().encode(stored.result.stderr).length, 16384);
  assert.equal(stored.result.stdout.includes('\uFFFD'), false);
  assert.equal(state.result.stdout.length, 6000);
  assert.equal(state.result.stderr.length, 20000);
  assert.equal(stored.input, 'user input');
  assert.equal(stored.result.status, 'success');
});

test('writing against hydrated defaults preserves template arrays when the native attribute starts empty', () => {
  const initial = { items: [{ name: 'first' }, { name: 'second' }] };
  const next = writeData(mergeNodeState(initial, {}), '/items/1/name', 'persisted edit');
  assert.deepEqual(next.items, [{ name: 'first' }, { name: 'persisted edit' }]);
  assert.deepEqual(mergeNodeState(initial, restoreNodeState(persistNodeState(next))).items, next.items);
});
