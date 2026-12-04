import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const source = readFileSync(new URL('./a2ui-command.tsx', import.meta.url), 'utf8');
const catalog = JSON.parse(readFileSync(new URL('./a2ui-catalog.json', import.meta.url), 'utf8'));
const code = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX,
} }).outputText.replaceAll('"react"', JSON.stringify(import.meta.resolve('react')))
  .replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')))
  .replaceAll('"./a2ui-model"', JSON.stringify(new URL('./a2ui-model.ts', import.meta.url).href))
  .replaceAll('"./a2ui-catalog.json"', JSON.stringify('data:text/javascript;base64,' + Buffer.from(`export default ${JSON.stringify(catalog)}`).toString('base64')));
const { CommandButton, readCommandAction, readCommandArgs } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('CommandRun forwards only the approved action, preserving empty runtime and every optional field', () => {
  const component = { id: 'run', component: 'CommandRun', label: 'Run', disabled: false,
    runtime: '', cwd: '/work', argv: ['tool', '--version'], stdin: 'input', stream: false };
  const expected = { runtime: '', cwd: '/work', argv: ['tool', '--version'], stdin: 'input', stream: false };
  assert.deepEqual(readCommandArgs(component, {}), expected);
  assert.deepEqual(readCommandArgs({ argv: ['tool'] }, {}), { argv: ['tool'] });
  assert.deepEqual(readCommandAction({ functionCall: { '@call': 'exec', catalogId: catalog.catalogId, args: expected } }, {}, {}), expected);
});

test('literal CommandRun and the existing standard function action share data binding resolution', () => {
  const data = { runtime: '', argv: ['tool', 'arg'], stdin: 'root input' };
  const args = { runtime: { '@path': '/runtime' }, cwd: { '@path': 'cwd' }, argv: { '@path': '/argv' },
    stdin: { '@path': '/stdin' }, stream: true };
  const expected = { runtime: '', cwd: '/item', argv: ['tool', 'arg'], stdin: 'root input', stream: true };
  assert.deepEqual(readCommandArgs(args, data, { cwd: '/item' }), expected);
  assert.deepEqual(readCommandAction({ functionCall: { '@call': 'exec', args } }, data, { cwd: '/item' }, catalog.catalogId), expected);
  assert.deepEqual(readCommandArgs({ argv: ['tool', { '@path': '/stdin' }] }, data), { argv: ['tool', 'root input'] });
});

test('invalid command input never reaches the host', () => {
  for (const args of [undefined, {}, { argv: [] }, { argv: [1] }, { argv: ['tool'], runtime: null },
    { argv: ['tool'], cwd: 3 }, { argv: ['tool'], stdin: [] }, { argv: ['tool'], stream: 'yes' },
    { argv: { '@path': '/missing' } }]) assert.throws(() => readCommandArgs(args, {}));
  assert.throws(() => readCommandAction({ functionCall: { '@call': 'exec', args: { argv: ['tool'] } } }, {}, {}, 'wrong-catalog'));
});

test('rendering, rerendering and disabled controls do not execute commands', () => {
  let calls = 0;
  const host = { async exec() { calls++; return { stdout: '', stderr: '', exit_code: 0 }; } };
  for (const interactive of [false, true]) for (const disabled of [false, true]) {
    const markup = renderToStaticMarkup(createElement(CommandButton, {
      host, action: { argv: ['tool'] }, interactive, disabled,
    }, 'Run command'));
    assert.equal(markup.includes('disabled=""'), !interactive || disabled);
    assert.match(markup, />Run command<\/button>/);
  }
  assert.equal(calls, 0);
  assert.ok(!source.includes('fetch('));
  assert.equal(catalog.functions.exec.requiresUserActivation, true);
  assert.deepEqual(catalog.components.CommandRun.required, ['component', 'argv']);
});
