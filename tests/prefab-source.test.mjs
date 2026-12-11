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
import * as bridgeJSX from 'react/jsx-runtime';
import * as bridgeReactDOM from 'react-dom';
import * as bridgeReactDOMClient from 'react-dom/client';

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
const { installNativeHostImports, createPrefabLoader } = await import(frontendModule('src/frontend/siyuan/prefab-module.ts'));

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

test('native import map preserves actual React/ReactDOM/JSX export identity and installs once', async t => {
  const nodes = documentFixture(t);
  const original = globalThis.__ontologyFrontendHost;
  t.after(() => { if (original === undefined) delete globalThis.__ontologyFrontendHost; else globalThis.__ontologyFrontendHost = original; });
  installNativeHostImports(); installNativeHostImports();
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].type, 'importmap');
  const { imports } = JSON.parse(nodes[0].textContent);
  for (const [name, source] of Object.entries({ react: bridgeReact, 'react/jsx-runtime': bridgeJSX,
    'react-dom': bridgeReactDOM, 'react-dom/client': bridgeReactDOMClient })) {
    const actual = await import(imports[name]);
    assert.equal(actual.default, source.default ?? source);
    for (const key of Object.keys(source).filter(key => key !== 'default' && key !== '__esModule')) {
      assert.equal(actual[key], source[key], `${name}.${key}`);
    }
  }
});

test('CJS loader shares helpers, resolves TS/TSX extensions and cycles, preserves actions and keyed CSS across reload', async t => {
  const nodes = documentFixture(t);
  const compile = source => ts.transpileModule(source, { fileName: 'module.tsx', compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.NodeNext, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const compiled = {
    'Card.cjs': compile(`import React from 'react'; import { value, shared } from './helper'; import './card.css';
      export const css = '.extra{color:red}'; export const compact = true;
      export const onAction = async () => String(value); export const remote = () => import('https://esm.sh/zod');
      export default { name: 'ActualName', shared, react: React, component: () => <div>{value}</div> };`),
    'helper.cjs': compile(`export const value = 7; export const shared = {}; export { cycle } from './cycle.ts';`),
    'cycle.cjs': compile(`import { shared } from './helper.tsx'; export const cycle = () => shared;`),
    'card.css': '.card{display:flex}',
    'Other.cjs': 'module.exports = require("./helper");',
    'nothing.cjs': 'module.exports = null;',
  };
  const load = createPrefabLoader(compiled);
  const module = load('Card.cjs');
  assert.equal(module.default.name, 'ActualName');
  assert.equal(module.default.react.createElement, bridgeReact.createElement);
  assert.equal(await module.onAction(), '7');
  assert.equal(module.default.shared, load('Other.cjs').shared);
  assert.equal(load('helper.cjs').cycle(), load('Other.cjs').shared);
  assert.equal(load('Card.cjs'), module);
  assert.equal(load('nothing.cjs'), null);
  assert.deepEqual(nodes.map(node => node.id), ['ontology-prefab:card.css', 'ontology-prefab:Card.cjs']);
  createPrefabLoader({ ...compiled, 'card.css': '.card{display:grid}' })('Card.cjs');
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].textContent, '.card{display:grid}');
  assert.throws(() => load('missing.cjs'), /module not found/);
  assert.throws(() => createPrefabLoader({ 'Bad.cjs': 'require("unprovided-vendor")' })('Bad.cjs'), /Unsupported prefab dependency/);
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
