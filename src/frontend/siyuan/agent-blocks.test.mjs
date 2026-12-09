import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const sdk = moduleURL(`export const models = { editor: [] }, native = { calls: [], messages: [], result: {code: 0} };
export const getAllModels = () => models; export const showMessage = message => native.messages.push(message);
export async function fetchSyncPost(route, data) { native.calls.push({route, data}); return native.result; }`);
const { models, native } = await import(sdk);
const { outputText } = ts.transpileModule(await readFile(new URL('./agent-blocks.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
});
const { registerAgentBlocks, openAgentUri } = await import(moduleURL(outputText.replace('from "siyuan"', `from ${JSON.stringify(sdk)}`)));

class Element {
  children = []; parentElement; attrs = {}; dataset = {}; listeners = new Map(); isConnected = true;
  constructor(kind) { this.kind = kind; }
  append(child) { child.parentElement = this; this.children.push(child); }
  contains(child) { return child === this || this.children.some(item => item.contains(child)); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); this.parentElement = undefined; }
  getAttribute(name) { return this.attrs[name] ?? null; }
  setAttribute(name, value) { this.attrs[name] = value; }
  removeAttribute(name) { delete this.attrs[name]; }
  closest(selector) { return (selector === '[data-node-id]' ? this.kind === 'block' : this.className?.split(' ').includes(selector.slice(1))) ? this : this.parentElement?.closest(selector); }
  querySelector(selector) {
    if (selector.includes('> .protyle-attr >')) return this.children.find(c => c.kind === 'attrs')?.children.find(c => c.kind === 'bookmark') ?? null;
    return this.children.find(child => selector === ':scope > .protyle-attr' ? child.kind === 'attrs' : child.className?.split(' ').includes(selector.split('.').at(-1))) ?? null;
  }
  querySelectorAll() { return this.children.filter(child => child.kind === 'block' && (child.attrs['custom-agent-uri'] !== undefined || child.attrs.bookmark === 'agent-proposed')); }
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  removeEventListener(name, listener) { assert.equal(this.listeners.get(name), listener); this.listeners.delete(name); }
}

test('native attribute buttons reconcile once, preserve editing and dispose with protyle and plugin lifecycle', async t => {
  const originals = { window: globalThis.window, Element: globalThis.Element, MutationObserver: globalThis.MutationObserver };
  t.after(() => { for (const [name, value] of Object.entries(originals)) if (value === undefined) delete globalThis[name]; else globalThis[name] = value; models.editor = []; });
  const navigations = [], observers = [];
  globalThis.Element = Element;
  globalThis.window = { open: (...args) => navigations.push(args) };
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(element, options) { this.element = element; this.options = options; }
    disconnect() { this.disconnected = true; }
  };
  const editor = new Element('editor');
  editor.ownerDocument = { createElement: () => new Element('button') };
  const block = new Element('block'), attrs = new Element('attrs');
  block.dataset.nodeId = '20260101000000-abcdefg';
  block.attrs['custom-agent-uri'] = 'openui://Notice?text=hello';
  block.body = 'Untouched Markdown'; block.append(attrs); editor.append(block);
  const protyle = { wysiwyg: { element: editor } };
  models.editor = [{ editor: { protyle } }];
  const events = new Map(), plugin = { eventBus: { on: (name, fn) => events.set(name, fn), off(name, fn) { assert.equal(events.get(name), fn); events.delete(name); } } };
  const openui = [];
  const dispose = registerAgentBlocks(plugin, uri => { openui.push(uri); return true; });
  assert.equal(attrs.children.length, 1);
  const [button] = attrs.children;
  assert.equal(button.type, 'button'); assert.equal(button.contentEditable, 'false');
  assert.equal(button.attrs['aria-label'], 'Open agent source');
  observers[0].callback(); events.get('switch-protyle')({ detail: { protyle } });
  assert.equal(attrs.children.length, 1); assert.equal(observers.length, 1);
  let prevented = 0, stopped = 0;
  const event = type => ({ type, target: button, button: 0, preventDefault() { prevented++; }, stopImmediatePropagation() { stopped++; } });
  editor.listeners.get('mousedown')(event('mousedown'));
  assert.equal(openui.length, 0);
  editor.listeners.get('click')(event('click'));
  assert.deepEqual(openui, ['openui://Notice?text=hello']); assert.equal(prevented, 2); assert.equal(stopped, 2);
  block.attrs['custom-agent-uri'] = 'https://example.com/agent'; observers[0].callback();
  assert.match(button.title, /https:\/\/example.com\/agent/);
  editor.listeners.get('click')(event('click'));
  assert.deepEqual(navigations, [['https://example.com/agent', '_blank', 'noopener,noreferrer']]);
  for (const uri of ['', 'not a URI', 'javascript:alert(1)', 'data:text/html,test', 'vbscript:run']) {
    block.attrs['custom-agent-uri'] = uri; observers[0].callback(); assert.equal(attrs.children.length, 0);
  }
  block.attrs['custom-agent-uri'] = 'siyuan://blocks/20260101000000-abcdefg'; observers[0].callback();
  assert.equal(attrs.children.length, 1);
  delete block.attrs['custom-agent-uri']; observers[0].callback(); assert.equal(attrs.children.length, 0);
  block.attrs['custom-agent-uri'] = 'https://example.com'; observers[0].callback();
  attrs.remove(); const replacement = new Element('attrs'); block.append(replacement); observers[0].callback();
  assert.equal(attrs.children.length, 0); assert.equal(replacement.children.length, 1);
  block.attrs.bookmark = 'agent-proposed'; observers[0].callback();
  const label = new Element('bookmark'), memo = new Element('memo'); replacement.append(label); replacement.append(memo);
  const confirm = replacement.querySelector(':scope > .okf-agent-confirm');
  assert.equal(replacement.children.filter(c => c.dataset.action === 'confirm').length, 1);
  observers[0].callback(); assert.equal(replacement.children.filter(c => c.dataset.action === 'confirm').length, 1);
  const clickConfirm = () => editor.listeners.get('click')({ ...event('click'), target: confirm });
  native.result = { code: 1, msg: 'Native write failed' };
  clickConfirm(); await Promise.resolve();
  assert.equal(block.attrs.bookmark, 'agent-proposed'); assert.equal(confirm.disabled, false); assert.equal(native.messages.length, 1);
  native.calls = []; native.result = { code: 0 };
  clickConfirm(); clickConfirm(); assert.equal(confirm.disabled, true); await Promise.resolve();
  assert.deepEqual(native.calls, [{route: '/api/attr/setBlockAttrs', data: {id: block.dataset.nodeId, attrs: {bookmark: ''}}}]);
  assert.equal(block.attrs.bookmark, undefined); assert.equal(block.attrs['custom-agent-uri'], 'https://example.com');
  assert.equal(replacement.children.includes(label), false); assert.equal(replacement.children.includes(memo), true);
  assert.equal(replacement.children.filter(c => c.dataset.action === 'confirm').length, 0);
  memo.remove();
  delete block.attrs['custom-agent-uri']; block.attrs.bookmark = 'agent-proposed'; observers[0].callback();
  assert.equal(replacement.children.length, 1); assert.equal(replacement.children[0].dataset.action, 'confirm');
  delete block.attrs.bookmark; block.attrs['custom-agent-uri'] = 'https://example.com'; observers[0].callback();
  assert.equal(block.body, 'Untouched Markdown');
  events.get('destroy-protyle')({ detail: { protyle } });
  assert.equal(replacement.children.length, 0); assert.equal(editor.listeners.size, 0); assert.equal(observers[0].disconnected, true);
  events.get('loaded-protyle-dynamic')({ detail: { protyle } }); assert.equal(replacement.children.length, 1);
  dispose(); assert.equal(events.size, 0); assert.equal(editor.listeners.size, 0); assert.equal(replacement.children.length, 0); assert.equal(observers[1].disconnected, true);
});

test('OpenUI stays internal and desktop app/external URIs use Electron shell exactly once', async t => {
  const original = globalThis.window;
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  const calls = [], internal = [];
  globalThis.window = { require(name) { assert.equal(name, 'electron'); return { shell: { async openExternal(uri) { calls.push(uri); } } }; } };
  const open = uri => { internal.push(uri); return true; };
  openAgentUri('openui://Notice?text=hello', open);
  openAgentUri('https://example.com/agent', open);
  openAgentUri('siyuan://blocks/20260101000000-abcdefg', open);
  await Promise.resolve();
  assert.deepEqual(internal, ['openui://Notice?text=hello']);
  assert.deepEqual(calls, ['https://example.com/agent', 'siyuan://blocks/20260101000000-abcdefg']);
});
