import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { defineComponent } from '@openuidev/react-lang';
import { z } from 'zod/v4';

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const compile = async file => ts.transpileModule(await readFile(new URL(file, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const parserURL = moduleURL((await compile('../../frontend_core/fgeneral/openui-uri.ts')).replace('from "zod/v4"', `from ${JSON.stringify(import.meta.resolve('zod/v4'))}`));
const { parseOpenUiUri } = await import(parserURL);
const components = [defineComponent({ name: 'FileExplorer', description: '',
  props: z.object({ runtime: z.string(), cwd: z.string(), path: z.string().optional() }), component: () => null,
}), defineComponent({ name: 'Text', description: '', props: z.object({ text: z.string(), count: z.coerce.number().optional() }), component: () => null })];

test('URL APIs preserve nested values, canonicalize name/query order and defer validation/coercion to the source schema', () => {
  const cwd = '/notes/a b?x=1&y=2#文件', path = 'https://example.com/a?q="quoted"&part=2#section';
  const query = new URLSearchParams({ runtime: 'mac', cwd, path });
  const binding = parseOpenUiUri(`openui://FileExplorer?${query}`, components);
  assert.equal(binding.prefabName, 'FileExplorer');
  assert.deepEqual(binding.props, { runtime: 'mac', cwd, path });
  assert.equal(binding.uri, parseOpenUiUri(`openui://fileexplorer?${new URLSearchParams({ path, cwd, runtime: 'mac' })}`, components).uri);
  assert.deepEqual(parseOpenUiUri('openui://TEXT?text=%24literal%20%22%29&count=2', components).props, { text: '$literal ")', count: 2 });
  const exactNames = ['FileExplorer', 'FleetStats', 'Git'].map(name => defineComponent({ name, description: '', props: z.object({}), component: () => null }));
  for (const component of exactNames) {
    assert.equal(parseOpenUiUri(`openui://${component.name}`, exactNames).prefabName, component.name);
    assert.equal(parseOpenUiUri(`openui://${component.name.toLowerCase()}`, exactNames).prefabName, component.name);
  }
  for (const slug of ['file-explorer', 'fleet-stats']) assert.throws(() => parseOpenUiUri(`openui://${slug}`, exactNames), /Unknown OpenUI prefab/);
  assert.throws(() => parseOpenUiUri('openui://Missing', components), /Unknown OpenUI prefab/);
  assert.throws(() => parseOpenUiUri('openui://FileExplorer?root=not-an-alias', components), /runtime|cwd/);
  for (const href of ['file:///notes/a', 'https://example.com/', 'siyuan://blocks/document', 'vscode://file/a', '/relative']) {
    assert.equal(parseOpenUiUri(href, components), null);
  }
});

const stubURL = moduleURL(`
export const roots = [], calls = [], messages = [], prefabModules = {};
export let tabOptions, failure;
export function configure(options) { tabOptions = options; }
export function failNext(reason) { failure = reason; }
export const OpenUIPrefab = () => null, WebPortal = () => null;
export function createRoot(element) {
 const root = { element, view: null, unmounts: 0, render(view) { this.view = view; }, unmount() { this.unmounts++; } };
 roots.push(root); return root;
}
export function showMessage(...args) { messages.push(args); }
export async function openTab(options) {
 calls.push(options);
 if (failure) { const reason = failure; failure = undefined; throw reason; }
 const element = document.createElement('div');
 const tab = { headElement: {}, focuses: 0, parent: { switchTab() { tab.focuses++; } }, close() { tabOptions.destroy.call(view); } };
 const view = { element, tab, data: options.custom.data };
 tabOptions.init.call(view); return view;
}
`);
const stubs = await import(stubURL);
const output = await compile('./openui-uri.tsx');
const { registerOpenUiUriTabs } = await import(moduleURL(output.replace(/from "([^"]+)"/g, (_, name) =>
  `from ${JSON.stringify(name === 'react/jsx-runtime' ? import.meta.resolve(name) : name.includes('fgeneral/openui-uri') ? parserURL : stubURL)}`)));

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
  for (const key of Object.keys(stubs.prefabModules)) delete stubs.prefabModules[key];
  components.forEach(component => { stubs.prefabModules[component.name + '.tsx'] = { default: component }; });
  const service = registerOpenUiUriTabs(plugin, {});
  t.after(() => { service.dispose(); Object.assign(globalThis, original); });
  return { service, Element, click, removed: () => removed };
}

const settled = async () => { await Promise.resolve(); await Promise.resolve(); };

test('one generic tab renders structured props, focuses canonical duplicates, unmounts on close/unload and toasts failures', async t => {
  const { service, removed, click } = environment(t);
  const href = 'openui://FileExplorer?runtime=mac&cwd=%2Ftmp';
  assert.equal(service.openOpenUiUri(href, { title: 'Files' }), true);
  await settled();
  const view = stubs.roots[0].view;
  assert.deepEqual(view.props.props, { runtime: 'mac', cwd: '/tmp' });
  assert.equal(view.props.prefabName, 'FileExplorer');
  assert.equal(stubs.calls[0].custom.title, 'Files');
  service.openOpenUiUri('openui://fileexplorer?cwd=%2Ftmp&runtime=mac');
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
  service.openOpenUiUri('openui://FileExplorer?root=/tmp');
  assert.equal(stubs.messages.length, 2);
  stubs.failNext(new Error('Native open failed'));
  service.openOpenUiUri('openui://Text?text=failure');
  await settled();
  assert.match(stubs.messages.at(-1)[0], /Native open failed/);
  service.dispose();
  assert.equal(stubs.roots[1].unmounts, 1);
  assert.equal(removed(), click);
  assert.equal(service.openOpenUiUri(href), false);
});

test('capture consumes only unmodified primary OpenUI clicks on Protyle links and custom anchors', t => {
  const { Element, click } = environment(t);
  const event = (attribute, href, changes = {}) => {
    const link = new Element(); link.attributes = { [attribute]: href };
    const target = new Element(); target.link = link;
    const result = { target, button: 0, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...changes };
    click(result); return result;
  };
  for (const attribute of ['data-href', 'href']) {
    const intercepted = event(attribute, 'openui://Text?text=literal');
    assert.equal(intercepted.prevented, true); assert.equal(intercepted.stopped, true);
  }
  for (const changes of [{ button: 1 }, { button: 2 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) {
    assert.equal(event('data-href', 'openui://Text?text=literal', changes).prevented, undefined);
  }
  for (const href of ['file:///tmp', 'https://example.com', 'siyuan://blocks/document']) {
    assert.equal(event('href', href).prevented, undefined);
  }
  assert.equal(event('data-href', 'openui://Unknown').prevented, true);
  assert.equal(stubs.calls.length, 1);
  assert.equal(stubs.messages.length, 1);
});


test('URI resolution reads current native modules after runtime additions and schema updates', async t => {
  const { service } = environment(t);
  const definition = schema => defineComponent({ name: 'RuntimeOnly', description: '', props: schema, component: () => null });
  stubs.prefabModules['RuntimeOnly.tsx'] = { default: definition(z.object({ value: z.string() })) };
  service.openOpenUiUri('openui://runtimeonly?value=first');
  await settled();
  assert.deepEqual(stubs.roots.at(-1).view.props.props, { value: 'first' });
  stubs.prefabModules['RuntimeOnly.tsx'] = { default: definition(z.object({ value: z.string(), revision: z.literal('updated') })) };
  service.openOpenUiUri('openui://RuntimeOnly?value=second');
  assert.match(stubs.messages.at(-1)[0], /revision/);
  assert.equal(stubs.calls.length, 1);
  service.openOpenUiUri('openui://RuntimeOnly?value=second&revision=updated');
  await settled();
  assert.deepEqual(stubs.roots.at(-1).view.props.props, { value: 'second', revision: 'updated' });
});
