import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

function transpile(path) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replaceAll('"react"', JSON.stringify(import.meta.resolve('react')))
    .replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
}
const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const icon = moduleUrl(transpile('./document-icon.tsx'));
const { CardHeader } = await import(moduleUrl(transpile('./card-header.tsx').replaceAll('"./document-icon"', JSON.stringify(icon))));
const actions = { openNode() {}, openInTab() {}, async copyNodeUri() {} };

for (const mode of ['card', 'tab']) {
  test(`${mode} plain document header exposes editor and standard link only`, () => {
    const markup = renderToStaticMarkup(createElement(CardHeader, {
      node: { id: 'node', label: 'Hardware document', nodeType: 'hardware' }, mode, actions,
    }));
    assert.equal((markup.match(/<button /g) ?? []).length, 2);
    assert.equal((markup.match(/<svg /g) ?? []).length, 3);
    assert.match(markup, /data-node-type="hardware"/);
    assert.match(markup, /title="Open original document" aria-label="Open original document"/);
    assert.match(markup, /title="Copy document link" aria-label="Copy document link"/);
    assert.doesNotMatch(markup, /Open in tab|Fullscreen|okf-canvas-link/);
    assert.equal(markup.replace(/<[^>]*>/g, ''), 'Hardware document');
  });
  test(`${mode} prefab view keeps the shared expand action`, () => {
    const markup = renderToStaticMarkup(createElement(CardHeader, {
      node: { id: 'view', label: 'Prefab', prefab: { type: 'a2ui', payload: [] } }, mode, actions,
    }));
    assert.equal((markup.match(/<button /g) ?? []).length, 3);
    const expanded = mode === 'card' ? 'Open in tab' : 'Fullscreen';
    assert.ok(markup.includes(`title="${expanded}" aria-label="${expanded}"`));
  });
}

test('view-only prefabs expose view expansion without document actions', () => {
  const markup = renderToStaticMarkup(createElement(CardHeader, {
    node: { id: 'view', label: 'View-only node', hasDocument: false }, mode: 'card', view: true, actions,
  }));
  assert.equal((markup.match(/<button /g) ?? []).length, 1);
  assert.doesNotMatch(markup, /Open original document|Copy document link/);
  assert.match(markup, /title="Open in tab"/);
});
