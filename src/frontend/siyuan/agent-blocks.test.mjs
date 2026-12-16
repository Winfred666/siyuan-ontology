import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const url = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const compile = async name => ts.transpileModule(await readFile(new URL(name, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText;
const sdk = url('export const showMessage = () => {}, fetchSyncPost = () => {}, getAllModels = () => ({editor: []});');
const snapshot = url((await compile('./agent-snapshot.ts')).replace('"siyuan"', JSON.stringify(sdk)));
const diff = url(await compile('./agent-text-diff.ts'));
const native = url((await compile('./agent-native-diff.ts')).replace('"./agent-snapshot"', JSON.stringify(snapshot)).replace('"./agent-text-diff"', JSON.stringify(diff)));
let source = (await compile('./agent-blocks.ts')).replace('"siyuan"', JSON.stringify(sdk)).replace('"./agent-native-diff"', JSON.stringify(native)).replace('"./agent-snapshot"', JSON.stringify(snapshot)).replace('"./agent-text-diff"', JSON.stringify(diff));
for (const name of ['react', 'react-dom/client', 'lucide-react']) source = source.replace(`"${name}"`, JSON.stringify(import.meta.resolve(name)));
const { openAgentUri } = await import(url(source));

test('source routing keeps OpenUI internal and uses browser/Electron for external URIs', t => {
  const original = globalThis.window;
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  const opened = [], internal = [];
  globalThis.window = { open: (...args) => opened.push(args) };
  openAgentUri('https://example.com/source?q=1#comment', uri => internal.push(uri));
  assert.deepEqual(opened, [['https://example.com/source?q=1#comment', '_blank', 'noopener,noreferrer']]);
  globalThis.window = { require: () => ({ shell: { async openExternal(uri) { opened.push(uri); } } }) };
  openAgentUri('openui://Text?value=source', uri => internal.push(uri));
  openAgentUri('https://example.com/', () => false);
  assert.deepEqual(internal, ['openui://Text?value=source']);
  assert.equal(opened[1], 'https://example.com/');
});

test('the deletion hint locks only the empty block and clears with its baseline', async () => {
  const { highlightChanges } = await import(native);
  const baseline = 'custom-ontology-before-agent', hint = 'data-ontology-deleted-label';
  const attrs = new Map([[baseline, 'one two three four'], ['data-type', 'NodeParagraph']]);
  const input = { textContent: '', querySelector: () => null, setAttribute(key, value) { this[key] = value; } };
  const block = {
    getAttribute: key => attrs.get(key), hasAttribute: key => attrs.has(key), querySelector: () => input,
    setAttribute: (key, value) => attrs.set(key, value), removeAttribute: key => attrs.delete(key),
  };
  const render = () => highlightChanges({ querySelectorAll: () => [block] });
  render();
  assert.deepEqual([attrs.get(hint), attrs.get('contenteditable'), input.contenteditable], ['“one two three…” is deleted', 'false', 'false']);
  attrs.delete(baseline);
  render();
  assert.deepEqual([attrs.has(hint), attrs.has('contenteditable'), input.contenteditable], [false, false, 'true']);
});

test('native title highlights use the nested input once and clear independently of body edits', async t => {
  const { collectEditableText, highlightChanges } = await import(native);
  const original = globalThis.Element;
  t.after(() => { if (original === undefined) delete globalThis.Element; else globalThis.Element = original; });
  globalThis.Element = class {};
  const titleText = { nodeType: 3, data: 'Gallery revised title' };
  const title = {
    matches: selector => selector === '.protyle-title',
    querySelectorAll: selector => selector === '.protyle-title__input' ? [titleText] : [titleText, titleText],
  };
  const body = {
    matches: () => false, hasAttribute: () => false, getAttribute: () => 'Body original text', querySelector: () => null,
    querySelectorAll: () => [{ nodeType: 3, data: 'Body fresh text' }],
  };
  const editor = {
    querySelectorAll: () => [body],
    ownerDocument: { createRange: () => ({
      setStart(node, offset) { this.start = offset; },
      setEnd(node, offset) { this.text = node.data.slice(this.start, offset); },
    }) },
  };
  const highlights = before => highlightChanges(editor, title, before).map(range => range.text);
  assert.equal(collectEditableText(title).text, titleText.data);
  assert.deepEqual(highlights('__NEW__'), ['Gallery revised title', 'fresh']);
  assert.deepEqual(highlights('Gallery previous title'), ['revised', 'fresh']);
  titleText.data = 'Gallery final title';
  assert.deepEqual(highlights('Gallery previous title'), ['final', 'fresh']);
  assert.deepEqual(highlights(titleText.data), ['fresh']);
  assert.deepEqual(highlights(''), ['fresh']);
});
