import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const host = moduleURL('export class Setting { items = []; addItem(item) { this.items.push(item); } } export const showMessage = () => {};');
const prefabs = moduleURL(`export const prefabModules = {
  '../../frontend_prefabs/Notice.tsx': { default: { name: 'Notice' } },
  '../../frontend_prefabs/Run.ts': { default: { name: 'RunCommand' } },
};`);
const revision = '1234567890abcdef1234567890abcdef12345678';
const code = ts.transpileModule(readFileSync('src/frontend/siyuan/settings.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText.replace('import.meta.env.VITE_SOURCE_REVISION', JSON.stringify(revision))
  .replace('from "siyuan"', `from ${JSON.stringify(host)}`).replace('from "./prefabs"', `from ${JSON.stringify(prefabs)}`);
const { createNativeSettings } = await import(moduleURL(code));

test('prefab settings only lists discovered source names as revision-pinned repository links', t => {
  const original = globalThis.document;
  globalThis.document = { createElement: tag => ({ tag, children: [], append(child) { this.children.push(child); } }) };
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  const setting = createNativeSettings({});
  assert.deepEqual(setting.items.map(item => item.title), ['Save debounce (ms)', 'Prefabs']);
  const list = setting.items[1].createActionElement();
  assert.equal(list.tag, 'ul');
  assert.deepEqual(list.children.map(item => {
    assert.equal(item.tag, 'li');
    assert.equal(item.children.length, 1);
    const [link] = item.children;
    assert.equal(link.tag, 'a');
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
    return [link.textContent, link.href];
  }), [
    ['Notice', `https://github.com/Winfred666/siyuan-ontology/blob/${revision}/src/frontend_prefabs/Notice.tsx`],
    ['RunCommand', `https://github.com/Winfred666/siyuan-ontology/blob/${revision}/src/frontend_prefabs/Run.ts`],
  ]);
});
