import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { defineComponent } from '@openuidev/react-lang';
import { openuiLibrary } from '@openuidev/react-ui/genui-lib';
import { z } from 'zod/v4';
import { parseOpenUiUri } from '../../frontend_core/fgeneral/openui-uri.ts';
const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const compile = async file => ts.transpileModule(await readFile(new URL(file, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const components = Object.values(openuiLibrary.components);
const stubURL = moduleURL(`
export const roots = [], calls = [], messages = [];
export let tabOptions, failure;
export function configure(options) { tabOptions = options; }
export function failNext(reason) { failure = reason; }
export const OpenUIPrefab = () => null;
export function createRoot(element) {
 const root = { element, view: null, unmounts: 0, render(view) { this.view = view; }, unmount() { this.unmounts++; } };
 roots.push(root); return root;
}
export function showMessage(...args) { messages.push(args); }
export async function openTab(options) {
 calls.push(options);
 if (failure) { const reason = failure; failure = undefined; throw reason; }
 if (options.doc) return;
 const element = document.createElement('div');
 const tab = { headElement: {}, focuses: 0, parent: { switchTab() { tab.focuses++; } }, close() { tabOptions.destroy.call(view); } };
 const view = { element, tab, data: options.custom.data };
 tabOptions.init.call(view); return view;
}
`);
const stubs = await import(stubURL);
const output = await compile('./openui-uri.tsx');
const { registerOpenUiUriTabs } = await import(moduleURL(output.replace(/from "([^"]+)"/g, (_, name) => {
  if (name.endsWith('fgeneral/openui-uri')) name += '.ts';
  const url = ['react-dom/client', 'siyuan'].includes(name) || name.endsWith('/openui-prefab') ? stubURL : import.meta.resolve(name);
  return `from ${JSON.stringify(url)}`;
})));
function environment(t) {
  const original = { document: globalThis.document, Element: globalThis.Element };
  class Element {
    children = [];
    textContent = 'Link title';
    ownerDocument = { createElement: () => new Element() };
    append(child) { this.children.push(child); child.parent = this; }
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
    closest(selector) { assert.equal(selector, '[data-type~="a"][data-href], a[href]'); return this.link ?? null; }
    getAttribute(name) { return this.attributes?.[name] ?? null; }
  }
  let click, removed;
  globalThis.Element = Element;
  globalThis.document = { createElement: () => new Element(),
    addEventListener(type, handler, capture) { assert.equal(type, 'click'); assert.equal(capture, true); click = handler; },
    removeEventListener(type, handler, capture) { assert.equal(type, 'click'); assert.equal(capture, true); removed = handler; },
  };
  stubs.roots.length = stubs.calls.length = stubs.messages.length = 0;
  const plugin = { name: 'ontology', app: {}, addTab: stubs.configure };
  const service = registerOpenUiUriTabs(plugin, { library: openuiLibrary });
  t.after(() => { service.dispose(); Object.assign(globalThis, original); });
  return { service, Element, click, removed: () => removed };
}
const settled = async () => { await Promise.resolve(); await Promise.resolve(); };
test('one generic tab renders structured props, focuses canonical duplicates, unmounts on close/unload and toasts failures', async t => {
  const { service, removed, click } = environment(t);
  const href = 'openui://Text?value=Hello%20world&variant=text';
  assert.equal(service.openOpenUiUri(href, { title: 'Greeting' }), true);
  await settled();
  const view = stubs.roots[0].view;
  assert.deepEqual(view.props.props, openuiLibrary.components.Text.props.parse({ value: 'Hello world' }));
  assert.equal(view.props.prefabName, 'Text');
  assert.equal(stubs.calls[0].custom.title, 'Greeting');
  assert.equal(stubs.tabOptions.type, 'ontology_openui_uri');
  assert.equal(stubs.calls[0].custom.id, 'ontologyontology_openui_uri');
  service.openOpenUiUri('openui://text?variant=text&value=Hello+world');
  assert.equal(stubs.calls.length, 1);
  const duplicate = { data: stubs.calls[0].custom.data, element: document.createElement('div'), tab: { close() { this.closed = true; } } };
  stubs.tabOptions.init.call(duplicate);
  assert.equal(duplicate.tab.closed, true);
  stubs.tabOptions.destroy.call({ element: stubs.roots[0].element.parent });
  assert.equal(stubs.roots[0].unmounts, 1);
  service.openOpenUiUri(href);
  await settled();
  assert.equal(stubs.calls.length, 2);
  service.openOpenUiUri('openui://Unknown');
  service.openOpenUiUri('openui://Text?variant=text');
  assert.equal(stubs.messages.length, 2);
  stubs.failNext(new Error('Native open failed'));
  service.openOpenUiUri('openui://Text?value=failure');
  await settled();
  assert.match(stubs.messages.at(-1)[0], /Native open failed/);
  service.dispose();
  assert.equal(stubs.roots[1].unmounts, 1);
  assert.equal(removed(), click);
  assert.equal(service.openOpenUiUri(href), false);
});
test('capture consumes plain and Command primary OpenUI clicks on Protyle links and custom anchors', t => {
  const { Element, click } = environment(t);
  const event = (attribute, href, changes = {}) => {
    const link = new Element(); link.attributes = { [attribute]: href };
    const target = new Element(); target.link = link;
    const result = { target, button: 0, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...changes };
    click(result); return result;
  };
  for (const attribute of ['data-href', 'href']) {
    for (const metaKey of [false, true]) {
      const intercepted = event(attribute, `openui://Text?value=${attribute}-${metaKey}`, { metaKey });
      assert.equal(intercepted.prevented, true); assert.equal(intercepted.stopped, true);
    }
  }
  for (const metaKey of [false, true]) {
    for (const changes of [{ button: 1 }, { button: 2 }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) {
      assert.equal(event('data-href', 'openui://Text?value=literal', { ...changes, metaKey }).prevented, undefined);
    }
    for (const href of ['file:///tmp', 'https://example.com', 'siyuan://blocks/document']) {
      assert.equal(event('href', href, { metaKey }).prevented, undefined);
    }
  }
  assert.equal(event('data-href', 'openui://Unknown').prevented, true);
  assert.equal(stubs.calls.length, 4);
  assert.equal(stubs.messages.length, 1);
});

test('OpenUI link actions route components, notes and external links to the correct target', t => {
  const { service } = environment(t);
  const original = globalThis.window;
  const opened = [];
  globalThis.window = { open: (...args) => opened.push(args) };
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  const open = url => service.onAction({ type: 'open_url', params: { url } });
  open('openui://Text?value=Linked');
  assert.equal(stubs.roots[0].view.props.props.value, 'Linked');
  assert.equal(stubs.roots[0].view.props.onAction, service.onAction);
  const id = '0'.repeat(14) + '-example';
  open(`siyuan://blocks/${id}?focus=1`);
  assert.deepEqual(stubs.calls[1].doc, { id, action: ['cb-get-context', 'cb-get-focus'] });
  open('https://example.com/');
  open('javascript:alert(1)');
  assert.deepEqual(opened, [['https://example.com/', '_blank', 'noopener,noreferrer']]);
  assert.equal(stubs.calls.length, 2);
});

const uri = (name, props) => `openui://${name}?${new URLSearchParams(Object.entries(props)
  .map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))}`;

test('generic schema decoding handles JSON scalars/objects/defaults without changing literal strings', () => {
  const SchemaProbe = defineComponent({ name: 'SchemaProbe', description: '', props: z.object({
    text: z.string(), enabled: z.boolean(), count: z.number().int(), options: z.object({ urls: z.array(z.string()) }),
    nullable: z.number().nullable(), omitted: z.boolean().default(true), coerced: z.coerce.number().optional(),
  }), component: () => null });
  const props = { text: '[1,2]', enabled: false, count: 2, options: { urls: ['https://example.com/a?q="quoted"&part=2#section'] }, nullable: null, coerced: '3' };
  assert.deepEqual(parseOpenUiUri(uri('SchemaProbe', props), [SchemaProbe]).props, { ...props, omitted: true, coerced: 3 });
  for (const text of ['true', 'false', 'null', '123', '"quoted"', '{"nested":1}', '']) {
    assert.equal(parseOpenUiUri(uri('Text', { value: text }), components).props.value, text);
  }
  for (const invalid of [{ count: 'oops' }, { count: '2.5' }, { enabled: 'no' }, { options: '[]' }]) {
    assert.throws(() => parseOpenUiUri(uri('SchemaProbe', { ...props, ...invalid }), [SchemaProbe]));
  }
});

test('URL handling remains native and component names have no aliases', () => {
  for (const slug of ['text-view', 'Missing']) assert.throws(() => parseOpenUiUri(`openui://${slug}`, components), /Unknown OpenUI prefab/);
  assert.throws(() => parseOpenUiUri('openui://Text?label=not-an-alias', components), /value/);
  for (const href of ['file:///notes/a', 'https://example.com/', 'siyuan://blocks/document', 'vscode://file/a', '/relative']) {
    assert.equal(parseOpenUiUri(href, components), null);
  }
});
