import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const stubURL = moduleURL(`
export const roots = [];
export const OpenUIInline = () => null, ViewError = () => null, WebPortal = () => null;
export function createRoot(element) {
 const root = { element, view: null, unmounts: 0, render(view) { this.view = view; }, unmount() { this.unmounts++; } };
 roots.push(root); return root;
}
`);
const { roots, OpenUIInline } = await import(stubURL);
const { outputText } = ts.transpileModule(await readFile(new URL('./openui-block.tsx', import.meta.url), 'utf8'), { compilerOptions: {
  target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX,
} });
const { registerOpenUIBlocks } = await import(moduleURL(outputText.replace(/from "([^"]+)"/g, (_, name) =>
  `from ${JSON.stringify(name === 'react/jsx-runtime' ? import.meta.resolve(name) : stubURL)}`)));

test('native SDK insertion and mounting forward raw content, shared host and tab actions, and return React cleanup', t => {
  const original = globalThis.window;
  globalThis.window = { siyuan: { config: {} } };
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  let breadcrumb, added, inserted;
  const plugin = { name: 'ontology', customBlockRenders: {}, addBreadcrumbButton(options) { breadcrumb = options; } };
  const host = { exec() { assert.fail('Rendering must never execute a command'); } }, openInTab = () => {}, setContent = () => true;
  registerOpenUIBlocks(plugin, host, openInTab);
  const protyle = { disabled: false, lute: { Md2BlockDOM: value => value }, getInstance: () => ({ insert: value => { inserted = value; } }) };
  breadcrumb.callback({ preventDefault() {} }, protyle);
  assert.match(inserted, /^;;;ontology\/openui\n/);
  assert.match(inserted, /root = Stack/);
  inserted = undefined;breadcrumb.callback({ preventDefault() {} }, { ...protyle, disabled: true });assert.equal(inserted, undefined);
  const element = { classList: { add(value) { added = value; } },
    closest(selector) { return selector === '.protyle[data-node-id]' ? { dataset: { nodeId: 'document' } } : selector.includes('NodeCustomBlock') ? { dataset: { nodeId: 'block' } } : { getAttribute: () => 'true' }; },
  };
  const raw = '{"authored":"JSONL &quot;"}\n';
  const cleanup = plugin.customBlockRenders.openui.render({ element, content: raw, setContent });
  const root = roots.at(-1);assert.equal(root.element, element);assert.equal(added, 'ontology-root');assert.equal(root.view.type, OpenUIInline);
  assert.equal(root.view.props.nodeId, 'document');assert.equal(root.view.props.blockId, 'block');assert.equal(root.view.props.content, raw);assert.equal(root.view.props.setContent, setContent);
  assert.equal(root.view.props.host, host);assert.equal(root.view.props.openInTab, openInTab);assert.equal(root.view.props.writable, true);
  cleanup();assert.equal(root.unmounts, 1);
});
