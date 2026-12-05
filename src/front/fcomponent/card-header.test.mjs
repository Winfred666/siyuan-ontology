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
const NativeDocumentIcon = ({icon, size, className}) => createElement('svg', { 'data-native-icon': icon ?? 'native-default', width: size, className });
const CardHeader = props => createElement(DocumentIconRenderer, { value: NativeDocumentIcon }, createElement(Header, props));
const actions = { openNode() {}, openInTab() {}, async copyNodeUri() {} };

test('every compact card keeps its name while the shared neighbor header reuses Jump and copy', () => {
  for (const homeFrame of [undefined, 'Home']) {
    const markup = renderToStaticMarkup(createElement(CardHeader, {
      node: { id: 'node', label: 'Always named' }, mode: 'card', actions, compact: true, homeFrame,
    }));
    assert.match(markup, /<strong[^>]*>Always named<\/strong>/);
    assert.ok(markup.includes(`aria-label="${homeFrame ? 'Jump' : 'Open original document'}"`));
    assert.match(markup, /aria-label="Copy document link"/);
    if (homeFrame) assert.match(markup, /Home frame: Home/);
  }
});

for (const mode of ['card', 'tab']) {
  test(`${mode} plain document header exposes editor and standard link only`, () => {
    const markup = renderToStaticMarkup(createElement(CardHeader, {
      node: { id: 'node', label: 'Hardware document', nodeType: 'hardware' }, mode, actions,
    }));
    assert.equal((markup.match(/<button /g) ?? []).length, 2);
    assert.equal((markup.match(/<svg /g) ?? []).length, 3);
    assert.match(markup, /data-native-icon="native-default"/);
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
  return moduleUrl(transpile(path).replace(/import (["'])[^"'\n]+\.scss\1;/g, '').replace(/from (["'])([^"'\n]+)\1/g, (statement, _quote, specifier) => {
    if (!specifier.startsWith('.')) return `from ${JSON.stringify(import.meta.resolve(specifier))}`;
    const target = new URL(specifier, new URL(path, import.meta.url));
    const file = specifier.endsWith('.json') ? target : ['.ts', '.tsx'].map(ext => new URL(target.href + ext)).find(existsSync);
    return `from ${JSON.stringify(frontendModule(file.href))}`;
  }));
}

test('generated A2UI and prefab models use the independent shared command action', async () => {
  const { readCommandAction } = await import(frontendModule('./a2ui-command.tsx'));
  const action = readCommandAction({ functionCall: { '@call': 'exec', catalogId: 'urn:okf:canvas:catalog:1', args: {
    argv: ['cat'], runtime: { '@path': '/runtime' }, cwd: '/', stdin: { '@path': 'input' }, stream: true,
  } } }, { runtime: 'configured-provider' }, { input: 'hello' });
  assert.deepEqual(action, { argv: ['cat'], runtime: 'configured-provider', cwd: '/', stdin: 'hello', stream: true });
  assert.throws(() => readCommandAction({ functionCall: { '@call': 'exec', args: { argv: ['cat'] } } }, {}, {}), /command catalog/);
  const calls = [];
  const host = {
    async exec(action) { calls.push(action); return { stdout: '[]', stderr: '', exit_code: 0 }; },
  };
  const { git } = await import(frontendModule('./git-cms-model.ts'));
  const { readFleet } = await import(frontendModule('./fleet-stats-model.ts'));
  const target = { runtime: 'configured-provider', cwd: '/repo', machine: 'mac' };
  await git(host, target, ['status']);
  await readFleet(host, target, new AbortController().signal);
  assert.deepEqual(calls, [
    { runtime: 'configured-provider', cwd: '/repo', argv: ['git', '--literal-pathspecs', '-C', '/repo', 'status'] },
    { runtime: 'configured-provider', argv: ['fleet-stats', 'status', 'mac', '-n', '24'] },
  ]);
});

const svgPath = 'M12 2 22 20H2Z';
test('WebView normal and compact faces use native icons unless a named or SvgPath override is set', () => {
  for (const compact of [false, true]) for (const icon of [undefined, 'globe', 'book-open', { svgPath }]) {
    const payload = [{ version: '1.0', createSurface: { surfaceId: 'web', catalogId: 'urn:okf:canvas:catalog:1',
      components: [{ id: 'root', component: 'WebView', url: 'https://example.org', ...(icon === undefined ? {} : { icon }) }],
    } }];
    const markup = renderToStaticMarkup(createElement(CardHeader, {
      node: { id: 'web', label: 'WebView', prefab: { type: 'a2ui', payload } }, mode: 'card', actions, compact,
    }));
    if (typeof icon === 'object') assert.ok(markup.includes(`viewBox="0 0 24 24" width="${compact ? 40 : 18}"`) && markup.includes(`<path d="${svgPath}"`));
    else if (icon) assert.match(markup, new RegExp(`data-icon="${icon}" width="${compact ? 40 : 18}"`));
    else assert.match(markup, /data-native-icon="native-default"/);
  }
});


test('SCM and explorer use the original GitBranch and Folder on card, tab and compact faces', () => {
  for (const [component, icon] of [['Git', 'git-branch'], ['FileExplorer', 'folder']]) {
    for (const mode of ['card', 'tab']) for (const compact of [false, true]) {
      const payload = [{ version: '1.0', createSurface: { surfaceId: component, catalogId: 'urn:okf:canvas:catalog:1',
        components: [{ id: 'root', component, runtime: 'mac', cwd: '/repo' }],
      } }];
      const markup = renderToStaticMarkup(createElement(CardHeader, {
        node: { id: component, label: component, prefab: { type: 'a2ui', payload } }, mode, actions, compact,
      }));
      assert.ok(markup.includes('lucide-' + icon));
      assert.ok(markup.includes(`width="${compact ? 24 : 18}"`));
      assert.doesNotMatch(markup, /data-node-type/);
    }
  }
});


test('invalid runtime-prefab locations remain visible A2UI errors', async () => {
  const { RuntimePrefab } = await import(frontendModule('./runtime-prefab.tsx'));
  for (const component of [
    { id: 'root', component: 'FileExplorer', cwd: '/repo' },
    { id: 'root', component: 'FileExplorer', runtime: 'mac', cwd: '/repo', path: null },
    { id: 'root', component: 'Git', checkouts: null },
  ]) {
    const markup = renderToStaticMarkup(createElement(RuntimePrefab, {
      component, model: {}, data: {}, scopePath: '', write() {}, host: {}, interactive: true,
    }));
    assert.match(markup, /role="alert"/);
  }
});
