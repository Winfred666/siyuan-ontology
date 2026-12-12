import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { defineComponent } from '@openuidev/react-lang';
import { openuiLibrary } from '@openuidev/react-ui/genui-lib';
import { z } from 'zod/v4';
import { frontendModule } from '../../frontend_prefabs/test-modules.mjs';
const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const compile = async file => ts.transpileModule(await readFile(new URL(file, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const parserURL = moduleURL((await compile('../../frontend_core/fgeneral/openui-uri.ts')).replace('from "zod/v4"', `from ${JSON.stringify(import.meta.resolve('zod/v4'))}`));
const components = await Promise.all(['FileExplorer', 'Git', 'Chart'].map(async name =>
  (await import(frontendModule(`./${name}.tsx`))).default));
const stubURL = moduleURL(`
export const roots = [], calls = [], messages = [], components = {};
export const getPrefabLibraries = () => ({ library: { components } });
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
    hasAttribute(name) { return this.getAttribute(name) !== null; }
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
  for (const key of Object.keys(stubs.components)) delete stubs.components[key];
  Object.assign(stubs.components, openuiLibrary.components);
  components.forEach(component => { stubs.components[component.name] = component; });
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
  assert.deepEqual(view.props.props, { runtime: 'mac', cwd: '/tmp', path: '.' });
  assert.equal(view.props.prefabName, 'FileExplorer');
  assert.equal(stubs.calls[0].custom.title, 'Files');
  assert.equal(stubs.tabOptions.type, 'ontology_openui_uri');
  assert.equal(stubs.calls[0].custom.id, 'ontologyontology_openui_uri');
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
    const result = { target, composedPath: () => [target], button: 0, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...changes };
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
  const shadow = { target: new Element() };
  shadow.target.attributes = { 'data-openui-diagram': '' };
  assert.equal(event('href', 'vscode://file/example', shadow).prevented, undefined);
  assert.equal(event('href', 'openui://Text?value=shadow', shadow).prevented, true);
  assert.equal(event('data-href', 'openui://Unknown').prevented, true);
  assert.equal(stubs.calls.length, 5);
  assert.equal(stubs.messages.length, 1);
});

test('URI resolution reads current native modules after runtime additions and schema updates', async t => {
  const { service } = environment(t);
  const definition = schema => defineComponent({ name: 'RuntimeOnly', description: '', props: schema, component: () => null });
  stubs.components.RuntimeOnly = definition(z.object({ value: z.string() }));
  service.openOpenUiUri('openui://runtimeonly?value=first');
  await settled();
  assert.deepEqual(stubs.roots.at(-1).view.props.props, { value: 'first' });
  stubs.components.RuntimeOnly = definition(z.object({ value: z.string(), revision: z.literal('updated') }));
  service.openOpenUiUri('openui://RuntimeOnly?value=second');
  assert.match(stubs.messages.at(-1)[0], /revision/);
  assert.equal(stubs.calls.length, 1);
  service.openOpenUiUri('openui://RuntimeOnly?value=second&revision=updated');
  await settled();
  assert.deepEqual(stubs.roots.at(-1).view.props.props, { value: 'second', revision: 'updated' });
});
test('URI tabs validate scalar Git fields and structured FileExplorer/Chart fields without DSL conversion', async t => {
  const { service } = environment(t);
  const examples = {
    Git: { runtime: 'mac', cwd: '/tmp', selectedFile: 'a & b.txt', lines: [1, 2] },
    FileExplorer: { runtime: '', cwd: '/tmp', path: '.', selectedFile: 'a & b.txt', lines: [1, 2] },
    Chart: { name: 'studio', title: 'Studio rhythm', labels: ['Focus', 'Rest'], values: [40, 60], kind: 'pie' },
  };
  for (const [name, props] of Object.entries(examples)) {
    const query = new URLSearchParams(Object.entries(props).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
    service.openOpenUiUri(`openui://${name}?${query}`);
    await settled();
    assert.equal(stubs.roots.at(-1).view.props.prefabName, name);
    assert.deepEqual(stubs.roots.at(-1).view.props.props, props);
  }
  assert.equal(stubs.messages.length, 0);
});
