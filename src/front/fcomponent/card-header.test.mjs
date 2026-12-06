import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

function transpile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replaceAll('"react"', JSON.stringify(import.meta.resolve('react')))
    .replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')))
    .replaceAll('"lucide-react"', JSON.stringify(import.meta.resolve('lucide-react')))
    .replaceAll('"lucide-react/dynamic"', JSON.stringify(dynamicIcon));
}
const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const dynamicIcon = moduleUrl(`import { createElement } from ${JSON.stringify(import.meta.resolve('react'))};
export { iconNames } from ${JSON.stringify(import.meta.resolve('lucide-react/dynamic'))};
export const DynamicIcon = ({name, size, ...props}) => createElement('svg', {...props, 'data-icon': name, width: size});`);
const { CardHeader: Header } = await import(frontendModule('./card-header.tsx'));
const { DocumentIconRenderer } = await import(frontendModule('./document-icon.tsx'));
const { DocumentLinkDrag } = await import(frontendModule('./document-link-drag.ts'));
const NativeDocumentIcon = ({icon, size, className}) => createElement('svg', { 'data-native-icon': icon ?? 'native-default', width: size, className });
const CardHeader = props => createElement(DocumentIconRenderer, { value: NativeDocumentIcon }, createElement(Header, props));
const actions = { openNode() {}, openInTab() {} };

test('every compact card keeps its name while the shared neighbor header reuses Jump without a copy button', () => {
  for (const homeFrame of [undefined, 'Home']) {
    const markup = renderToStaticMarkup(createElement(CardHeader, {
      node: { id: 'node', label: 'Always named' }, mode: 'card', actions, compact: true, homeFrame,
    }));
    assert.match(markup, /<strong[^>]*>Always named<\/strong>/);
    assert.ok(markup.includes(`aria-label="${homeFrame ? 'Jump' : 'Open original document'}"`));
    assert.doesNotMatch(markup, /Copy document link/);
    if (homeFrame) assert.match(markup, /Home frame: Home/);
  }
});

for (const mode of ['card', 'tab']) {
  test(`${mode} plain document header exposes only the editor action`, () => {
    const markup = renderToStaticMarkup(createElement(CardHeader, {
      node: { id: 'node', label: 'Hardware document', nodeType: 'hardware' }, mode, actions,
    }));
    assert.equal((markup.match(/<button /g) ?? []).length, 1);
    assert.equal((markup.match(/<svg /g) ?? []).length, 2);
    assert.match(markup, /data-native-icon="native-default"/);
    assert.match(markup, /title="Open original document" aria-label="Open original document" draggable="false"/);
    assert.doesNotMatch(markup, /Copy document link/);
    assert.doesNotMatch(markup, /Open in tab|Fullscreen|okf-canvas-link/);
    assert.equal(markup.replace(/<[^>]*>/g, ''), 'Hardware document');
  });
}

test('canvas prefab header keeps Open in tab', () => {
  const markup = renderToStaticMarkup(createElement(CardHeader, {
    node: { id: 'view', label: 'Prefab', prefab: { type: 'openui', source: 'invalid source', blockId: 'block' } }, mode: 'card', actions,
  }));
  assert.equal((markup.match(/<button /g) ?? []).length, 2);
  assert.match(markup, /title="Open in tab" aria-label="Open in tab"/);
});

test('view-only prefabs expose view expansion without document actions', () => {
  const markup = renderToStaticMarkup(createElement(CardHeader, {
    node: { id: 'view', label: 'View-only node', hasDocument: false }, mode: 'card', view: true, actions,
  }));
  assert.equal((markup.match(/<button /g) ?? []).length, 1);
  assert.doesNotMatch(markup, /Open original document|Copy document link/);
  assert.match(markup, /title="Open in tab"/);
});

function frontendModule(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  if (path.endsWith('.json')) return moduleUrl(`export default ${source}`);
  return moduleUrl(transpile(path).replace(/import (["'])[^"'\n]+\.scss\1;/g, '').replace(/from (["'])([^"'\n]+)\1/g, (statement, _quote, specifier) => {
    if (!specifier.startsWith('.')) return `from ${JSON.stringify(import.meta.resolve(specifier))}`;
    const target = new URL(specifier, new URL(path, import.meta.url));
    const file = specifier.endsWith('.json') ? target : ['.ts', '.tsx'].map(ext => new URL(target.href + ext)).find(existsSync);
    return `from ${JSON.stringify(frontendModule(file.href))}`;
  }));
}

test('headers use native metadata without interpreting source', () => {
  const markup = renderToStaticMarkup(createElement(CardHeader, {
    node: { id: 'view', label: 'Native title', icon: '1f680', prefab: { type: 'openui', source: 'not UI syntax', blockId: 'block' } },
    mode: 'card', actions,
  }));
  assert.match(markup, /data-native-icon="1f680"/);
  assert.match(markup, /Native title/);
});

test('only the existing document action exports links; the face stays available for card movement', () => {
  for (const compact of [false, true]) for (const homeFrame of [undefined, 'Home']) {
    const markup = renderToStaticMarkup(createElement(DocumentLinkDrag, { value() {} }, createElement(CardHeader, {
      node: { id: 'node', label: 'Move me', icon: '1f680' }, mode: 'card', actions, compact, homeFrame,
    })));
    const face = markup.split('<span class="okf-card-actions')[0];
    assert.doesNotMatch(face, /nodrag|nopan|draggable|Drag document link/);
    assert.match(face, /data-native-icon="1f680"/);
    assert.equal((markup.match(/<button /g) ?? []).length, 1);
    assert.ok(markup.includes(`aria-label="${homeFrame ? 'Jump' : 'Open original document'}" draggable="true"`));
  }
});
