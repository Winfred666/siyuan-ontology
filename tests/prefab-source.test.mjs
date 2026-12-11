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
const code = ts.transpileModule(readFileSync('src/frontend/siyuan/settings.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText
  .replace('from "siyuan"', `from ${JSON.stringify(host)}`).replace('from "./prefabs"', `from ${JSON.stringify(prefabs)}`);
const { createNativeSettings } = await import(moduleURL(code));

test('prefab settings lists discovered names and accepted runtime source endpoints', t => {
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
    ['Notice', '/plugin/private/ontology/prefabs/source/Notice.tsx'],
    ['RunCommand', '/plugin/private/ontology/prefabs/source/Run.ts'],
  ]);
});

import { resolve, dirname, extname } from 'node:path';
import * as bridgeReact from 'react';
import * as bridgeCharts from 'recharts';
import { ArrowLeft } from 'lucide-react';
import CodeMirror from '@uiw/react-codemirror';
import { renderToStaticMarkup } from 'react-dom/server';
import { defineComponent } from '@openuidev/react-lang';
import { z } from 'zod/v4';

function frontendModule(file) {
  const source = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replace(/from (["'])([^"']+)\1/g, (_, quote, name) => {
    let url;
    if (!name.startsWith('.')) url = import.meta.resolve(name);
    else {
      const path = resolve(dirname(file), name);
      const candidate = extname(path) ? path : [path + '.ts', path + '.tsx'].find(path => {
        try { readFileSync(path); return true; } catch { return false; }
      });
      url = frontendModule(candidate);
    }
    return `from ${quote}${url}${quote}`;
  });
  return moduleURL(source);
}
const { createPrefabLoader } = await import(frontendModule('src/frontend/siyuan/prefab-module.ts'));

function documentFixture(t) {
  const original = globalThis.document;
  const nodes = [];
  globalThis.document = {
    getElementById: id => nodes.find(node => node.id === id),
    createElement: tag => ({ tag, isConnected: false }),
    head: { append(node) { node.isConnected = true; nodes.push(node); } },
  };
  t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
  return nodes;
}

test('CJS loader shares helpers, resolves TS/TSX extensions and cycles, preserves actions and keyed CSS across reload', async t => {
  const nodes = documentFixture(t);
  const compile = source => ts.transpileModule(source, { fileName: 'module.tsx', compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.NodeNext, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText;
  const compiled = {
    'Card.cjs': compile(`import React from 'react'; import { ArrowLeft } from 'lucide-react'; import CodeMirror from '@uiw/react-codemirror'; import { value, shared } from './helper'; import './card.css';
      export const css = '.extra{color:red}'; export const compact = true;
      export const onAction = async () => String(value);
      export default { name: 'ActualName', shared, react: React, icon: ArrowLeft, editor: CodeMirror, component: () => <div>{value}</div> };`),
    'helper.cjs': compile(`export const value = 7; export const shared = {}; export { cycle } from './cycle.ts';`),
    'cycle.cjs': compile(`import { shared } from './helper.tsx'; export const cycle = () => shared;`),
    'card.css': '.card{display:flex}',
    'Other.cjs': 'module.exports = require("./helper");',
    'nothing.cjs': 'module.exports = null;',
    'explorer-tree.cjs': 'module.exports = require("react-arborist");',
  };
  const load = createPrefabLoader(compiled);
  const module = load('Card.cjs');
  assert.equal(module.default.name, 'ActualName');
  assert.equal(module.default.react.createElement, bridgeReact.createElement);
  assert.equal(module.default.icon, ArrowLeft);
  assert.ok(module.default.editor === CodeMirror, "Bundled editor default export identity");
  assert.equal(await module.onAction(), '7');
  assert.equal(module.default.shared, load('Other.cjs').shared);
  assert.equal(load('helper.cjs').cycle(), load('Other.cjs').shared);
  assert.equal(load('Card.cjs'), module);
  assert.equal(load('nothing.cjs'), null);
  assert.deepEqual(Object.keys(load('explorer-tree.cjs')), ['Tree']);
  assert.deepEqual(nodes.map(node => node.id), ['ontology-prefab:card.css', 'ontology-prefab:Card.cjs']);
  createPrefabLoader({ ...compiled, 'card.css': '.card{display:grid}' })('Card.cjs');
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].textContent, '.card{display:grid}');
  assert.throws(() => load('missing.cjs'), /module not found/);
  assert.throws(() => createPrefabLoader({ 'Bad.cjs': 'require("unprovided-vendor")' })('Bad.cjs'), /Unsupported prefab dependency/);
  assert.throws(() => createPrefabLoader({ 'Bad.cjs': 'require("react-arborist")' })('Bad.cjs'), /Unsupported prefab dependency/);
});


test('Recharts is bundled with native React and retains vendor identity across fresh prefab loaders', t => {
  documentFixture(t);
  const compiled = { 'Chart.cjs': 'module.exports = { charts: require("recharts"), react: require("react") };' };
  const first = createPrefabLoader(compiled)('Chart.cjs');
  const reenabled = createPrefabLoader(compiled)('Chart.cjs');
  assert.equal(first.charts, bridgeCharts);
  assert.equal(first.charts, reenabled.charts);
  assert.equal(first.react.createElement, bridgeReact.createElement);
  assert.equal(reenabled.react, first.react);
  assert.throws(() => createPrefabLoader({ 'Bad.cjs': 'require("recharts/umd")' })('Bad.cjs'), /Unsupported prefab dependency/);
});

test('OpenUI icons render compact standalone and stacked components, with native fallback for noncompact sources', async () => {
  const { createElement, useContext } = bridgeReact;
  const { DocumentIconRenderer } = await import(frontendModule('src/frontend_core/fcomponent/document-icon.tsx'));
  const { OpenUIEnvironment } = await import(frontendModule('src/frontend_core/fcomponent/openui-environment.ts'));
  const { createPrefabLibraries, getPrefabLibraries, setPrefabLibraries } = await import(frontendModule('src/frontend_core/fcomponent/prefab-library.tsx'));
  const { openuiIconView } = await import(frontendModule('src/frontend_core/fcomponent/openui-library.tsx'));
  const { default: Text } = await import(frontendModule('src/frontend_prefabs/Text.tsx'));
  const Notice = defineComponent({ name: 'Notice', description: '', props: z.object({ text: z.string() }), component: ({ props }) => {
    const Icon = useContext(DocumentIconRenderer), environment = useContext(OpenUIEnvironment);
    return createElement('span', null, createElement(Icon, { icon: environment.icon, size: 12 }), props.text);
  } });
  const original = getPrefabLibraries();
  try {
    setPrefabLibraries(createPrefabLibraries({ components: [Text, Notice] }, [Notice]));
    const render = source => renderToStaticMarkup(createElement(DocumentIconRenderer, {
      value: ({ icon, size }) => createElement('svg', { 'data-native-icon': icon, width: size }),
    }, openuiIconView({ id: 'node', label: 'Note', icon: 'computer', prefab: { type: 'openui', blockId: 'block', source } }, {})));
    for (const source of ['root = Notice("Compact")', 'root = Stack([Text("Ignored"), Notice("Compact")])']) {
      const markup = render(source);
      assert.match(markup, /data-native-icon="computer" width="12"/);
      assert.match(markup, />Compact</);
      assert.doesNotMatch(markup, /Ignored/);
    }
    assert.equal(openuiIconView({ id: 'plain', label: 'Plain', icon: 'computer' }, {}), undefined);
    for (const source of ['root = Text("Not compact")', 'root = Stack([Text("Not compact")])']) {
      const markup = render(source);
      assert.match(markup, /data-native-icon="computer" width="40"/);
      assert.doesNotMatch(markup, /Not compact|<div(?![^>]*\bhidden\b)[^>]*class="ontology-compact-content"/);
    }
  } finally { setPrefabLibraries(original); }
});
