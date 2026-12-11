import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const KEY = 'custom-ontology-before-agent';
const SNAPSHOT = 'Hello old world';
const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const sdk = moduleURL(`export const models = { editor: [] }, native = { calls: [], messages: [], result: {code: 0}, responses: new Map() };
export const getAllModels = () => models; export const showMessage = message => native.messages.push(message);
export async function fetchSyncPost(route, data) {
  native.calls.push({route, data});
  const h = native.responses.get(route);
  return typeof h === 'function' ? h(data) : (h ?? native.result);
}`);
const { models, native } = await import(sdk);
const compile = async name => ts.transpileModule(await readFile(new URL(name, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText;
const snapURL = moduleURL((await compile('./agent-snapshot.ts')).replace('from "siyuan"', `from ${JSON.stringify(sdk)}`));
const diffURL = moduleURL(await compile('./agent-text-diff.ts'));
const renderURL = moduleURL((await compile('./agent-native-diff.ts')).replace('from "./agent-snapshot"', `from ${JSON.stringify(snapURL)}`).replace('from "./agent-text-diff"', `from ${JSON.stringify(diffURL)}`));
const { registerAgentBlocks, openAgentUri } = await import(
  moduleURL((await compile('./agent-blocks.ts')).replace('from "siyuan"', `from ${JSON.stringify(sdk)}`).replace('from "./agent-native-diff"', `from ${JSON.stringify(renderURL)}`).replace('from "./agent-snapshot"', `from ${JSON.stringify(snapURL)}`).replace('from "./agent-text-diff"', `from ${JSON.stringify(diffURL)}`)),
);

class TextNode {
  nodeType = 3;
  childNodes = [];
  constructor(data) { this.data = data; }
  get textContent() { return this.data; }
}

class Element {
  nodeType = 1;
  children = []; attrs = {}; dataset = {}; listeners = new Map(); isConnected = true; style = {};
  clientLeft = 0; clientTop = 0; scrollLeft = 0; scrollTop = 0;
  constructor(kind) { this.kind = kind; }
  get childNodes() { return this.children; }
  set textContent(value) { this.children = value ? [new TextNode(value)] : []; }
  get textContent() { return this.children.map(c => c.textContent ?? '').join(''); }
  append(...children) {
    for (const raw of children) {
      const child = typeof raw === 'string' ? new TextNode(raw) : raw;
      child.parentElement = this;
      if (child instanceof Element) child.offsetParent = this;
      this.children.push(child);
    }
  }
  prepend(child) { child.remove(); child.parentElement = this; child.isConnected = true; this.children.unshift(child); }
  contains(child) { return child === this || this.children.some(item => item instanceof Element && item.contains(child)); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); this.parentElement = undefined; this.isConnected = false; }
  getAttribute(name) { return this.attrs[name] ?? null; }
  setAttribute(name, value) { this.attrs[name] = value; }
  closest(selector) {
    const match = selector.startsWith('[data-node-id]') ? this.kind === 'block' && (!selector.includes(KEY) || !!this.attrs[KEY])
      : selector === '.protyle-wysiwyg' ? this.kind === 'editor'
      : selector === '[data-type="NodeListItem"]' ? false
      : this.kind === 'content';
    return match ? this : this.parentElement?.closest(selector);
  }
  matches(selector) {
    if (selector.includes('contenteditable="true"')) return this.attrs.contenteditable === 'true';
    if (selector.includes('[data-node-id]')) return this.kind === 'block' && (!selector.includes(KEY) || !!this.attrs[KEY]);
    return false;
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => {
      if (!(child instanceof Element)) return [];
      const self = selector.includes('contenteditable')
        ? (child.attrs.contenteditable === 'true' ? child : null)
        : selector.includes('[data-node-id')
          ? (child.kind === 'block' && (selector.includes('[data-node-id="') ? selector.includes(`"${child.dataset.nodeId}"`) : (!selector.includes(KEY) || !!child.attrs[KEY])) ? child : null)
          : null;
      return [self, ...child.querySelectorAll(selector)].filter(Boolean);
    });
  }
  get outerHTML() { return `<div>${this.textContent}</div>`; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  addEventListener(name, listener) { this.listeners.set(name, listener); }
  removeEventListener(name, listener) { assert.equal(this.listeners.get(name), listener); this.listeners.delete(name); }
  getBoundingClientRect() { return { left: 100, right: this.kind === 'content' ? 950 : 800, top: this.top ?? 150, bottom: (this.top ?? 150) + 60, width: this.kind === 'content' ? 850 : 700, height: 60 }; }
}

function setup(t) {
  const names = ['document', 'window', 'Element', 'HTMLElement', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'CSS', 'Highlight'];
  const originals = Object.fromEntries(names.map(name => [name, globalThis[name]]));
  t.after(() => { for (const [name, value] of Object.entries(originals)) if (value === undefined) delete globalThis[name]; else globalThis[name] = value; models.editor = []; });
  const observers = [], frames = new Map(), navigations = [], highlights = new Map(); let next = 0;
  globalThis.Element = globalThis.HTMLElement = Element;
  globalThis.window = { open: (...args) => navigations.push(args) };
  globalThis.CSS = { highlights };
  globalThis.Highlight = class { constructor(...ranges) { this.ranges = ranges; } };
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(element, options) { this.element = element; this.options = options; }
    disconnect() { this.disconnected = true; }
  };
  globalThis.requestAnimationFrame = callback => { frames.set(++next, callback); return next; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);

  const content = new Element('content'), editor = new Element('editor'), block = new Element('block'), editable = new Element('div');
  editable.attrs.contenteditable = 'true';
  editable.textContent = 'Hello new world';
  block.dataset.nodeId = '20260101000000-abcdefg'; block.attrs[KEY] = SNAPSHOT;
  block.attrs.bookmark = 'personal'; block.attrs.memo = 'native memo'; block.attrs['custom-agent-uri'] = 'https://example.com/source';
  block.append(editable); editor.append(block); content.append(editor);

  const doc = new Element('document');
  globalThis.document = doc;
  doc.createElement = kind => new Element(kind);
  doc.createTextNode = text => new TextNode(text);
  doc.createRange = () => {
    const r = { setStart(node, offset) { r.startNode = node; r.startOffset = offset; }, setEnd(node, offset) { r.endNode = node; r.endOffset = offset; } };
    return r;
  };
  doc.elementFromPoint = () => doc.hit;
  doc.getSelection = () => ({ focusNode: doc.selection });
  editor.ownerDocument = doc;
  const protyle = { wysiwyg: { element: editor }, block: { rootID: '20260101000000-rootdoc' } };
  models.editor = [{ editor: { protyle } }];
  const events = new Map(), plugin = { eventBus: { on: (name, fn) => events.set(name, fn), off(name, fn) { assert.equal(events.get(name), fn); events.delete(name); } } };
  const internal = []; native.calls = []; native.messages = []; native.result = { code: 0 }; native.responses.clear();
  const dispose = registerAgentBlocks(plugin, uri => { internal.push(uri); return true; });
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()); };
  const pointer = hit => { doc.hit = hit; content.listeners.get('pointermove')({ clientX: 200, clientY: 160 }); flush(); };
  const controls = content.children.find(child => child.className === 'okf-agent-controls');
  const [confirmBtn, revertBtn] = controls.children[0].children;
  const event = { preventDefault() {}, stopPropagation() {} };
  return { content, editor, block, editable, doc, controls, confirmBtn, revertBtn, observers, frames, events, protyle, internal, navigations, highlights, dispose, flush, pointer, event };
}

test('one native block at rest, one transient read-only preview on hover/caret, and nonmutating live highlights', t => {
  const s = setup(t);
  const { block, editable, editor, content, doc, controls, observers, highlights, flush, pointer } = s;
  flush();
  assert.equal(controls.hidden, true);
  assert.equal(content.children.length, 2);
  assert.equal(block.children.length, 1);
  assert.equal(editable.children.length, 1);
  assert.equal(controls.children.length, 1);
  assert.equal(highlights.get('okf-agent-added').ranges.length, 1);
  pointer(block);
  const preview = controls.children[0];
  assert.equal(preview.className, 'okf-agent-old-preview');
  assert.equal(preview.attrs.contenteditable, 'false');
  assert.equal(preview.textContent, 'Hello old world');
  assert.equal(preview.children.find(c => c.className === 'okf-agent-del').textContent, 'old');
  assert.equal(controls.hidden, false);
  pointer(preview); assert.equal(controls.hidden, false);
  editable.textContent = 'Hello updated world';
  observers[0].callback(); flush();
  assert.equal(block.attrs[KEY], SNAPSHOT);
  const range = highlights.get('okf-agent-added').ranges[0];
  assert.equal(range.startNode.data.slice(range.startOffset, range.endOffset), 'updated');
  pointer(content);
  assert.equal(controls.hidden, true);
  assert.equal(controls.children.length, 1);
  doc.activeElement = editor; doc.selection = block;
  content.listeners.get('pointerleave')(); flush();
  assert.equal(controls.hidden, false);
  assert.equal(controls.children[0], preview);
  const literal = '**literal** "null" &amp; <tag>\nnext';
  block.attrs[KEY] = literal; editable.textContent = literal;
  observers[0].callback(); flush();
  assert.equal(preview.textContent, literal);
  assert.equal(highlights.has('okf-agent-added'), false);
  block.attrs[KEY] = '__NEW__'; observers[0].callback(); flush();
  assert.equal(controls.children.length, 1);
  doc.activeElement = null; content.listeners.get('focusout')(); flush();
  assert.equal(controls.hidden, true);
  assert.equal(observers.length, 1);
  s.dispose();
  assert.equal(content.children.length, 1);
  assert.equal(highlights.size, 0);
  assert.equal(s.events.size, 0);
  assert.equal(doc.listeners.size, 0);
  assert.equal(content.listeners.size, 0);
  assert(observers.every(observer => observer.disconnected));
});

test('Confirm clears custom-ontology-before-agent="", Revert restores modified or deletes newly added blocks', async t => {
  const s = setup(t); const { block, controls, confirmBtn, revertBtn, pointer, event, flush, highlights } = s;
  assert.equal(confirmBtn.innerHTML, '<svg aria-hidden="true"><use href="#iconCheck"></use></svg>');
  assert.equal(revertBtn.innerHTML, '<svg aria-hidden="true"><use href="#iconUndo"></use></svg>');
  assert.equal(confirmBtn.getAttribute('aria-label'), 'Confirm changes');
  assert.equal(revertBtn.getAttribute('aria-label'), 'Revert changes');
  pointer(block);
  const clickConfirm = confirmBtn.listeners.get('click');
  native.result = { code: 1, msg: 'Native write failed' };
  await clickConfirm(event);
  assert.equal(block.attrs[KEY], SNAPSHOT);
  assert.equal(confirmBtn.disabled, false);
  assert.equal(native.messages.length, 1);

  native.calls = []; native.result = { code: 0 };
  let resolve;
  native.responses.set('/api/attr/setBlockAttrs', () => new Promise(done => { resolve = done; }));
  const pending = clickConfirm(event);
  await clickConfirm(event);
  assert.equal(native.calls.length, 1);
  assert.equal(confirmBtn.disabled, true);
  resolve({ code: 0 });
  await pending; flush();
  assert.equal(native.calls[0].route, '/api/attr/setBlockAttrs');
  assert.deepEqual(native.calls[0].data, { id: block.dataset.nodeId, attrs: { [KEY]: '' } });
  assert.equal(block.attrs[KEY], '');
  assert.equal(block.attrs.bookmark, 'personal');
  assert.equal(block.attrs['custom-agent-uri'], 'https://example.com/source');
  assert.equal(controls.hidden, true);
  assert.equal(highlights.size, 0);

  // Revert modified block
  block.attrs[KEY] = SNAPSHOT;
  s.observers[0].callback(); flush(); pointer(block);
  native.calls = []; native.responses.clear();
  native.responses.set('/api/attr/getBlockAttrs', ({ id }) => ({
    code: 0,
    data: id === block.dataset.nodeId ? { [KEY]: SNAPSHOT, 'custom-agent-uri': 'https://example.com/source' } : {},
  }));
  native.responses.set('/api/block/updateBlock', { code: 0 });
  native.responses.set('/api/attr/setBlockAttrs', { code: 0 });
  await revertBtn.listeners.get('click')(event); flush();
  assert.equal(native.calls.find(c => c.route === '/api/block/updateBlock').data.dataType, "dom");
  assert.equal(block.attrs[KEY], '');
  assert.equal(block.attrs['custom-agent-uri'], 'https://example.com/source');

  // Stale DOM snapshot after native confirmation must refuse before deleteBlock or updateBlock
  for (const staleAttr of ['__NEW__', SNAPSHOT]) {
    block.attrs[KEY] = staleAttr;
    s.observers[0].callback(); flush(); pointer(block);
    native.calls = []; native.messages = []; native.responses.clear();
    native.responses.set('/api/attr/getBlockAttrs', { code: 0, data: { 'custom-agent-uri': 'https://example.com/source' } });
    await revertBtn.listeners.get('click')(event); flush();
    assert.deepEqual(native.calls.map(c => c.route), ['/api/attr/getBlockAttrs']);
    assert.equal(native.messages.length, 1);
  }

  // Revert newly added ("__NEW__") block deletes it
  block.attrs[KEY] = '__NEW__';
  s.observers[0].callback(); flush(); pointer(block);
  native.calls = []; native.responses.clear();
  native.responses.set('/api/attr/getBlockAttrs', ({ id }) => ({ code: 0, data: id === block.dataset.nodeId ? { [KEY]: '__NEW__' } : {} }));
  native.responses.set('/api/block/deleteBlock', { code: 0 });
  await revertBtn.listeners.get('click')(event); flush();
  assert.ok(native.calls.some(c => c.route === '/api/block/deleteBlock' && c.data.id === block.dataset.nodeId));
});

test('native source menu preserves URI routing without injecting source buttons and is inert after unload', t => {
  const s = setup(t), items = [];
  const show = blocks => s.events.get('click-blockicon')({ detail: { blockElements: blocks, menu: { addItem: item => items.push(item) } } });
  show([s.block]); assert.equal(items.length, 1); assert.equal(items[0].label, 'Open agent source');
  items[0].click(); assert.deepEqual(s.navigations, [['https://example.com/source', '_blank', 'noopener,noreferrer']]);
  s.block.attrs['custom-agent-uri'] = 'openui://Text?text=source'; show([s.block]); items[1].click();
  assert.deepEqual(s.internal, ['openui://Text?text=source']);
  s.block.attrs['custom-agent-uri'] = 'javascript:alert(1)'; show([s.block]); show([s.block, s.block]); assert.equal(items.length, 2);
  s.dispose(); items[0].click(); assert.equal(s.navigations.length, 1);
});

test('desktop source URIs use Electron shell, while OpenUI stays internal', t => {
  const original = globalThis.window; t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  const calls = [], internal = [];
  globalThis.window = { require(name) { assert.equal(name, 'electron'); return { shell: { async openExternal(uri) { calls.push(uri); } } }; } };
  const open = uri => { internal.push(uri); return true; };
  openAgentUri('openui://Text?text=source', open); openAgentUri('https://example.com/source', open); openAgentUri('siyuan://blocks/20260101000000-abcdefg', open);
  assert.deepEqual(internal, ['openui://Text?text=source']); assert.deepEqual(calls, ['https://example.com/source', 'siyuan://blocks/20260101000000-abcdefg']);
});
