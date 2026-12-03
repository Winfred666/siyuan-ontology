import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const { outputText } = ts.transpileModule(readFileSync(new URL('./card-header.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
});
const code = outputText.replaceAll('"react"', JSON.stringify(import.meta.resolve('react')))
  .replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const { CardHeader } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

for (const mode of ['card', 'tab']) test(`${mode} header has two icon actions, consistent source semantics and tooltips`, () => {
  const markup = renderToStaticMarkup(createElement(CardHeader, {
    node: { id: 'node', label: 'A very long ordinary or prefab document title' }, mode,
    actions: { openNode() {}, openInTab() {} },
  }));
  assert.equal((markup.match(/<button /g) ?? []).length, 2);
  assert.equal((markup.match(/<svg /g) ?? []).length, 2);
  assert.match(markup, /title="Open original document" aria-label="Open original document"/);
  const expanded = mode === 'card' ? 'Open in tab' : 'Fullscreen';
  assert.ok(markup.includes(`title="${expanded}" aria-label="${expanded}"`));
  assert.doesNotMatch(markup, /Copy URI|okf-canvas-link/);
  assert.equal(markup.replace(/<[^>]*>/g, ''), 'A very long ordinary or prefab document title');
});

test('the published view-only node contract disables only the original-document action', () => {
  const markup = renderToStaticMarkup(createElement(CardHeader, {
    node: { id: 'view', label: 'View-only node', hasDocument: false }, mode: 'card',
    actions: { openNode() {}, openInTab() {} },
  }));
  assert.equal((markup.match(/<button /g) ?? []).length, 2);
  assert.equal((markup.match(/disabled=""/g) ?? []).length, 1);
  assert.match(markup, /title="No original document"/);
  assert.match(markup, /title="Open in tab"/);
});
