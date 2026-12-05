import assert from 'node:assert/strict';
import test from 'node:test';
import { getNodeState, setNodeState } from './node-state.ts';

const nodeId = '20261204115404-5lc5mqd';

test('node state uses native attributes, preserving unrelated attributes and clearing with null', async t => {
  const original = globalThis.fetch;
  const calls = [];
  const attrs = { 'custom-ontology-type': 'hardware' };
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, ...body, keepalive: options.keepalive });
    if (url.endsWith('/setBlockAttrs')) Object.assign(attrs, body.attrs);
    return Response.json({ code: 0, data: url.endsWith('/getBlockAttrs') ? attrs : null });
  };
  t.after(() => { globalThis.fetch = original; });
  assert.equal(await getNodeState(nodeId), null);
  await setNodeState(nodeId, { input: 'saved', result: { stdout: 'output', exit_code: 0 } });
  assert.deepEqual(await getNodeState(nodeId), { input: 'saved', result: { stdout: 'output', exit_code: 0 } });
  assert.equal(attrs['custom-ontology-type'], 'hardware');
  await setNodeState(nodeId, null);
  assert.equal(await getNodeState(nodeId), null);
  assert.equal(calls[0].url, '/api/attr/getBlockAttrs');
  assert.deepEqual(calls[1], { url: '/api/attr/setBlockAttrs', id: nodeId, attrs: { 'custom-ontology-a2ui-state': '{"input":"saved","result":{"stdout":"output","exit_code":0}}' }, keepalive: true });
  assert.deepEqual(calls[3].attrs, { 'custom-ontology-a2ui-state': '' });
});

test('reopening waits for a pending native save; reset is ordered after that save', async t => {
  const original = globalThis.fetch;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let saved = null;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(url);
    const body = JSON.parse(options.body);
    if (url.endsWith('/setBlockAttrs')) { await gate; saved = body.attrs['custom-ontology-a2ui-state']; }
    return Response.json({ code: 0, data: { 'custom-ontology-a2ui-state': saved } });
  };
  t.after(() => { globalThis.fetch = original; });
  const saving = setNodeState(nodeId, { input: 'last edit' });
  const reopening = getNodeState(nodeId);
  const resetting = setNodeState(nodeId, null);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(calls, ['/api/attr/setBlockAttrs']);
  release();
  await saving;
  assert.deepEqual(await reopening, { input: 'last edit' });
  await resetting;
  assert.equal(saved, '');
});

test('invalid native state and API failures are explicit errors, never silent empty state', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  for (const raw of ['{broken', '[]', 'null', '"text"']) {
    globalThis.fetch = async () => Response.json({ code: 0, data: { 'custom-ontology-a2ui-state': raw } });
    await assert.rejects(getNodeState(nodeId), /Saved view state/);
  }
  globalThis.fetch = async () => Response.json({ code: -1, msg: 'native write failed' });
  await assert.rejects(setNodeState(nodeId, {}), /native write failed/);
  globalThis.fetch = async () => new Response('', { status: 503 });
  await assert.rejects(getNodeState(nodeId), /HTTP 503/);
  await assert.rejects(getNodeState('not-a-block'), /document ID/);
});
