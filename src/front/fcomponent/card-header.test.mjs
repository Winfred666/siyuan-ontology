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
    .replaceAll('"lucide-react"', JSON.stringify(import.meta.resolve('lucide-react')));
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

function frontendModule(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  if (path.endsWith('.json')) return moduleUrl(`export default ${source}`);
  return moduleUrl(transpile(path).replace(/import ["']([^"'\n]+)\.scss["'];/g, '').replace(/from ["']([^"\'\n]+)["']/g, (statement, specifier) => {
    if (!specifier.startsWith('.')) return `from ${JSON.stringify(import.meta.resolve(specifier))}`;
    const target = new URL(specifier, new URL(path, import.meta.url));
    const file = specifier.endsWith('.json') ? target : ['.ts', '.tsx'].map(ext => new URL(target.href + ext)).find(existsSync);
    return `from ${JSON.stringify(frontendModule(file.href))}`;
  }));
}

test('a newly registered prefab uses the same injected host in card and tab without adapter wiring', async t => {
  const { Prefab, PrefabRegistry, canOpenPrefabView } = await import(frontendModule('./prefab-registry.tsx'));
  const calls = [];
  const results = [];
  const host = Object.freeze({
    async exec(action) { calls.push(['exec', action]); return { stdout: 'version', stderr: '', exit_code: 0 }; },
    async readDir(path) { calls.push(['readDir', path]); return []; },
    async openPath(path) { calls.push(['openPath', path]); return ''; },
    async readDocument(id) { calls.push(['readDocument', id]); return 'document'; },
  });
  PrefabRegistry['host-probe'] = props => {
    assert.equal(props.host, host);
    results.push(props.host.exec({ argv: ['tool', '--version'], cwd: '/' }), props.host.readDir('/'),
      props.host.openPath('/file'), props.host.readDocument(props.node.id));
    return createElement('p', null, `${props.mode} host connected`);
  };
  t.after(() => { delete PrefabRegistry['host-probe']; });
  const node = { id: 'probe', label: 'New prefab', nodeType: 'host-probe' };
  assert.equal(canOpenPrefabView(node), true);
  for (const mode of ['card', 'tab']) {
    const markup = renderToStaticMarkup(createElement(Prefab, { node, mode, actions, host, WebPortal: () => null, DocumentEditor: () => null }));
    assert.equal(markup, `<p>${mode} host connected</p>`);
  }
  assert.deepEqual(await Promise.all(results), Array(2).fill([{ stdout: 'version', stderr: '', exit_code: 0 }, [], '', 'document']).flat());
  assert.deepEqual(calls, Array(2).fill([
    ['exec', { argv: ['tool', '--version'], cwd: '/' }], ['readDir', '/'], ['openPath', '/file'], ['readDocument', 'probe'],
  ]).flat());
});

test('generated A2UI and prefab models use the independent shared command action', async () => {
  const { readCommandAction } = await import(frontendModule('./a2ui-command.tsx'));
  const action = readCommandAction({ functionCall: { '@call': 'exec', catalogId: 'urn:okf:canvas:catalog:1', args: {
    argv: ['cat'], runtime: { '@path': '/runtime' }, cwd: '/', stdin: { '@path': 'input' }, stream: true,
  } } }, { runtime: 'configured-provider' }, { input: 'hello' });
  assert.deepEqual(action, { argv: ['cat'], runtime: 'configured-provider', cwd: '/', stdin: 'hello', stream: true });
  assert.throws(() => readCommandAction({ functionCall: { '@call': 'exec', args: { argv: ['cat'] } } }, {}, {}), /command catalog/);
  const calls = [];
  const host = {
    async readDocument() { return '```json\n{"runtime":"configured-provider","cwd":"/repo","machine":"mac"}\n```'; },
    async exec(action) { calls.push(action); return { stdout: '[]', stderr: '', exit_code: 0 }; },
  };
  const { git } = await import(frontendModule('./git-cms-model.ts'));
  const { readFleet } = await import(frontendModule('./fleet-stats-model.ts'));
  await git(host, 'doc', ['status']);
  await readFleet(host, 'doc', new AbortController().signal);
  assert.deepEqual(calls, [
    { runtime: 'configured-provider', cwd: '/repo', argv: ['git', '--literal-pathspecs', '-C', '/repo', 'status'] },
    { runtime: 'configured-provider', argv: ['fleet-stats', 'status', 'mac', '-n', '24'] },
  ]);
});
