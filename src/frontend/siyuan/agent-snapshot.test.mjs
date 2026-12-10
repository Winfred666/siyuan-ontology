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
const { BEFORE_AGENT, NEW_BLOCK, clearBeforeAttr, revertAgentBlock } = await import(
  moduleURL(source.replace('from "siyuan"', `from ${JSON.stringify(sdk)}`)),
);

test('Revert reads only fresh raw native text, preserves human attrs, and deletes __NEW__ only', async t => {
  const original = globalThis.document;
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  let importedText;
  globalThis.document = { createElement: () => ({
    setAttribute() {}, append(child) { importedText = child.textContent; }, outerHTML: '<native-text-dom/>',
  }) };
  const before = '**literal** "quoted" &amp; <tag>\nnull';
  responses.set('/api/attr/getBlockAttrs', { code: 0, data: {
    id: 'block', updated: 'old', [BEFORE_AGENT]: before, bookmark: 'human', memo: 'line1\nline2', 'custom-agent-uri': 'siyuan://blocks/source',
  } });
  assert.deepEqual(await revertAgentBlock('block'), { deleted: false });
  assert.equal(importedText, before);
  assert.deepEqual(calls[1], { route: '/api/block/updateBlock', data: { id: 'block', dataType: 'dom', data: '<native-text-dom/>' } });
  assert.deepEqual(calls[2].data.attrs, { [BEFORE_AGENT]: '', bookmark: 'human', memo: 'line1_esc_newline_line2', 'custom-agent-uri': 'siyuan://blocks/source' });

  calls.length = 0;
  responses.set('/api/attr/getBlockAttrs', { code: 0, data: { [BEFORE_AGENT]: NEW_BLOCK } });
  assert.deepEqual(await revertAgentBlock('new'), { deleted: true });
  assert.deepEqual(calls.map(c => c.route), ['/api/attr/getBlockAttrs', '/api/block/deleteBlock']);

  for (const attrs of [{}, { [BEFORE_AGENT]: '' }]) {
    calls.length = 0;
    responses.set('/api/attr/getBlockAttrs', { code: 0, data: attrs });
    await assert.rejects(() => revertAgentBlock('confirmed'), /no pre-agent text/);
    assert.deepEqual(calls.map(c => c.route), ['/api/attr/getBlockAttrs']);
  }
  calls.length = 0;
  await clearBeforeAttr(['confirmed']);
  assert.deepEqual(calls[0], { route: '/api/attr/setBlockAttrs', data: { id: 'confirmed', attrs: { [BEFORE_AGENT]: '' } } });
});
