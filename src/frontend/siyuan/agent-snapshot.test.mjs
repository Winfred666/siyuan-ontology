import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const source = ts.transpileModule(await readFile(new URL('./agent-snapshot.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText;
const sdk = moduleURL(`export const calls = [], responses = new Map();
export async function fetchSyncPost(route, data) {
  calls.push({ route, data });
  return responses.get(route) ?? { code: 0 };
}`);
const { calls, responses } = await import(sdk);
const { BEFORE_AGENT, NEW_BLOCK, clearBeforeAttr, revertAgentBlock, acceptAgentBlock, deletedLabel } = await import(
  moduleURL(source.replace('from "siyuan"', `from ${JSON.stringify(sdk)}`)),
);

test('Revert reads only fresh raw native text, preserves human attrs, and deletes __NEW__ only', async t => {
  const original = globalThis.document;
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  let importedText;
  globalThis.document = { createElement: () => ({
    firstElementChild: { getAttribute: () => "NodeTabs" },
    setAttribute() {}, append(child) { importedText = child.textContent; }, outerHTML: '<native-text-dom/>',
  }) };
  responses.set('/api/block/getBlockDOM', { code: 0, data: { dom: '<native-text-dom/>' } });
  const before = '**literal** "quoted" &amp; <tag>\nnull';
  responses.set('/api/attr/getBlockAttrs', { code: 0, data: {
    id: 'block', updated: 'old', 'tabs-active-id': 'native-only', [BEFORE_AGENT]: before, bookmark: 'human', memo: 'line1\nline2', 'custom-agent-uri': 'siyuan://blocks/source',
  } });
  assert.deepEqual(await revertAgentBlock('block'), { deleted: false });
  assert.equal(importedText, before);
  assert.deepEqual(calls[3], { route: '/api/block/updateBlock', data: { id: 'block', dataType: 'dom', data: '<native-text-dom/>' } });
  assert.deepEqual(calls[4].data.attrs, { [BEFORE_AGENT]: '', bookmark: 'human', memo: 'line1_esc_newline_line2', 'custom-agent-uri': 'siyuan://blocks/source' });

  calls.length = 0;
  responses.set('/api/attr/getBlockAttrs', { code: 0, data: { [BEFORE_AGENT]: NEW_BLOCK } });
  assert.deepEqual(await revertAgentBlock('new'), { deleted: true });
  assert.deepEqual(calls.map(c => c.route), ['/api/sqlite/flushTransaction', '/api/attr/getBlockAttrs', '/api/block/deleteBlock']);

  for (const attrs of [{}, { [BEFORE_AGENT]: '' }]) {
    calls.length = 0;
    responses.set('/api/attr/getBlockAttrs', { code: 0, data: attrs });
    await assert.rejects(() => revertAgentBlock('confirmed'), /no pre-agent text/);
    assert.deepEqual(calls.map(c => c.route), ['/api/sqlite/flushTransaction', '/api/attr/getBlockAttrs']);
  }
});

test('Revert leaves unversioned paragraphs and their literal baseline intact after reopening', async t => {
  const original = globalThis.document;
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  globalThis.document = { createElement: () => ({ firstElementChild: { getAttribute: () => 'NodeParagraph' } }) };
  responses.set('/api/attr/getBlockAttrs', { code: 0, data: {
    [BEFORE_AGENT]: '[Target](siyuan://blocks/target) and [Search](https://example.org/?a=1&b=2)',
    'custom-agent-uri': 'siyuan://blocks/source', memo: 'keep',
  } });
  responses.set('/api/block/getBlockDOM', { code: 0, data: { dom: '<div>Human correction</div>' } });
  calls.length = 0;
  await assert.rejects(revertAgentBlock('block'), /no saved revision/);
  assert.deepEqual(calls.map(c => c.route), ['/api/sqlite/flushTransaction', '/api/attr/getBlockAttrs', '/api/block/getBlockDOM']);
});

test('Accept clears only the baseline, and a failed fresh read never rejects stale content', async () => {
  calls.length = 0;
  await clearBeforeAttr(['block']);
  assert.deepEqual(calls, [{ route: '/api/attr/setBlockAttrs', data: { id: 'block', attrs: { [BEFORE_AGENT]: '' } } }]);
  responses.set('/api/sqlite/flushTransaction', { code: -1, msg: 'flush failed' });
  calls.length = 0;
  await assert.rejects(() => revertAgentBlock('block'), /flush failed/);
  assert.deepEqual(calls, [{ route: '/api/sqlite/flushTransaction', data: {} }]);
  responses.delete('/api/sqlite/flushTransaction');
});


test('Accept deletes a fresh empty original, but keeps human replacement content after a stale deletion view', async t => {
  const original = globalThis.document;
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  let live = '';
  globalThis.document = { createElement: () => ({ firstElementChild: {
    getAttribute: () => 'NodeParagraph',
    querySelector: () => ({ get textContent() { return live; }, querySelector: () => null }),
  } }) };
  responses.set('/api/block/getBlockDOM', { code: 0, data: { dom: '<native/>' } });
  responses.set('/api/attr/getBlockAttrs', { code: 0, data: { [BEFORE_AGENT]: 'original words' } });
  calls.length = 0;
  await acceptAgentBlock('block');
  assert.deepEqual(calls.map(c => c.route), ['/api/sqlite/flushTransaction', '/api/attr/getBlockAttrs', '/api/block/getBlockDOM', '/api/block/deleteBlock']);
  live = 'human replacement';
  calls.length = 0;
  await acceptAgentBlock('block');
  assert.equal(calls.at(-1).route, '/api/attr/setBlockAttrs');
  assert.deepEqual(calls.at(-1).data.attrs, { [BEFORE_AGENT]: '' });
  assert(!calls.some(c => c.route === '/api/block/deleteBlock'));
  assert.equal(deletedLabel('测试'.repeat(100)), '“' + '测试'.repeat(8) + '…” is deleted');
  assert.equal(deletedLabel('\u200b'), 'Empty block is deleted');
});

test('document reviews clear only the baseline, remove NEW documents, or restore the title without paragraph writes', async () => {
  const clear = { route: '/api/attr/setBlockAttrs', data: { id: 'doc', attrs: { [BEFORE_AGENT]: '' } } };
  responses.set('/api/attr/getBlockAttrs', { code: 0, data: { type: 'doc', [BEFORE_AGENT]: NEW_BLOCK } });
  calls.length = 0;
  await acceptAgentBlock('doc');
  assert.deepEqual(calls.slice(2), [clear]);
  for (const [before, route, data] of [
    [NEW_BLOCK, '/api/filetree/removeDocByID', { id: 'doc' }],
    ['Original title', '/api/filetree/renameDocByID', { id: 'doc', title: 'Original title' }],
  ]) {
    responses.set('/api/attr/getBlockAttrs', { code: 0, data: { type: 'doc', [BEFORE_AGENT]: before } });
    calls.length = 0;
    assert.deepEqual(await revertAgentBlock('doc'), { deleted: before === NEW_BLOCK });
    assert.deepEqual(calls.slice(2), [{ route, data }, ...(before === NEW_BLOCK ? [] : [clear])]);
    responses.set(route, { code: -1, msg: 'native operation failed' });
    calls.length = 0;
    await assert.rejects(() => revertAgentBlock('doc'), /native operation failed/);
    assert.deepEqual(calls.slice(2), [{ route, data }], 'failure keeps the baseline');
    responses.delete(route);
  }
});

test('title Revert flushes pending input and refreshes the same native editor only after success', async () => {
  const rename = '/api/filetree/renameDocByID';
  responses.set('/api/attr/getBlockAttrs', { code: 0, data: { type: 'doc', [BEFORE_AGENT]: 'Previous title' } });
  const title = {
    element: { dataset: { nodeId: 'doc' } },
    async flushPendingInput() { calls.push({ route: 'flush input' }); },
    setTitle(text) { calls.push({ route: 'set title', text }); },
  };
  calls.length = 0;
  await revertAgentBlock('doc', [], title);
  assert.deepEqual(calls.slice(2).map(c => c.route), ['flush input', rename, '/api/attr/setBlockAttrs', 'set title']);
  assert.equal(calls.at(-1).text, 'Previous title');

  responses.set(rename, { code: -1, msg: 'rename failed' });
  await assert.rejects(revertAgentBlock('doc', [], title), /rename failed/);
  assert.equal(calls.at(-1).route, rename);
  responses.delete(rename);
  title.element.dataset.nodeId = 'other';
  calls.length = 0;
  await revertAgentBlock('doc', [], title);
  assert.deepEqual(calls.slice(2).map(c => c.route), [rename, '/api/attr/setBlockAttrs']);
});
