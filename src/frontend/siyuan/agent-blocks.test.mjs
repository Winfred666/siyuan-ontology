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
  openAgentUri('siyuan://blocks/20260101000000-abcdefg', () => false);
  assert.deepEqual(internal, ['openui://Text?value=source']);
  assert.equal(opened[1], 'siyuan://blocks/20260101000000-abcdefg');
});


test('deletion placeholder is read-only, prefix-only and removed when live content returns', async () => {
  const { syncDeletedBlocks } = await import(native);
  const attrs = new Map([['custom-ontology-before-agent', 'one two three four five six seven eight'], ['data-type', 'NodeParagraph']]);
  let text = '';
  const editable = { get textContent() { return text; }, querySelector: () => null, setAttribute: (key, value) => { editable[key] = value; } };
  const block = {
    getAttribute: key => attrs.get(key), hasAttribute: key => attrs.has(key),
    setAttribute: (key, value) => attrs.set(key, value), removeAttribute: key => attrs.delete(key),
    querySelector: () => editable,
  };
  const editor = { querySelectorAll: () => [block] };
  syncDeletedBlocks(editor);
  assert.equal(attrs.get('data-ontology-deleted-label'), '“one two three four five six…” is deleted');
  assert.equal(attrs.get('contenteditable'), 'false');
  assert.equal(editable.contenteditable, 'false');
  text = 'replacement after deletion';
  syncDeletedBlocks(editor);
  assert(!attrs.has('data-ontology-deleted-label'));
  assert(!attrs.has('contenteditable'));
  assert.equal(editable.contenteditable, 'true');
  text = ''; syncDeletedBlocks(editor); syncDeletedBlocks(editor, false);
  assert(!attrs.has('data-ontology-deleted-label'), 'unload restores the native editor');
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
    matches: () => false, getAttribute: () => 'Body original text', querySelector: () => null,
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
