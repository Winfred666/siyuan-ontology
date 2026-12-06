import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
function frontendModule(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  if (path.endsWith('.json')) return moduleUrl(`export default ${source}`);
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText.replace(/import ["'][^"'\n]+\.scss["'];/g, '').replace(/from (["'])([^"'\n]+)\1/g, (_, quote, specifier) => {
    if (!specifier.startsWith('.')) return `from ${JSON.stringify(import.meta.resolve(specifier))}`;
    const target = new URL(specifier, new URL(path, import.meta.url));
    const file = specifier.endsWith('.json') ? target : ['.ts', '.tsx'].map(ext => new URL(target.href + ext)).find(existsSync);
    return `from ${JSON.stringify(frontendModule(file.href))}`;
  });
  return moduleUrl(code);
}
const { BoundControl } = await import(frontendModule('./a2ui-controls.tsx'));
const { A2UICard } = await import(frontendModule('./a2ui-card.tsx'));
const path = name => ({ '@path': name });
const data = { input: 'text', enabled: true, choice: ['one'], amount: 0.5, rows: [['answer', 2]], status: 'success' };
const render = (Component, props) => renderToStaticMarkup(createElement(Component, props));

test('standard controls read typed bindings and disable outside an interactive card', () => {
  for (const component of [
    { component: 'TextField', value: path('/input'), variant: 'shortText' },
    { component: 'TextField', value: path('/input'), variant: 'longText' },
    { component: 'CheckBox', value: path('/enabled') },
    { component: 'Slider', value: path('/amount'), max: 1 },
    { component: 'ChoicePicker', value: path('/choice'), options: [{ label: 'One', value: 'one' }] },
  ]) {
    for (const interactive of [true, false]) {
      const markup = render(BoundControl, { component: { id: 'field', label: 'Label', ...component }, data, scopePath: '', interactive, write() { assert.fail('No write during hydration'); } });
      assert.equal(markup.includes('disabled=""'), !interactive);
      assert.doesNotMatch(markup, /data-a2ui-error/);
    }
  }
});

test('missing and mistyped bindings remain local component errors', () => {
  for (const value of [undefined, 'literal', path('/absent'), path('/amount')]) {
    assert.match(render(BoundControl, { component: { id: 'field', component: 'TextField', value }, data, scopePath: '', interactive: true }), /data-a2ui-error="true"/);
  }
  const invalidCheck = { '@call': 'exec', args: { argv: ['tool'] } };
  assert.match(render(BoundControl, { component: { id: 'field', component: 'TextField', value: path('/input'), '@checks': [{ condition: invalidCheck }] }, data, scopePath: '' }), /Unsupported component function: exec/);
});

test('server rendering waits for host state hydration instead of creating transient form state', () => {
  const payload = [{ version: '1.0', createSurface: { surfaceId: 'form', dataModel: data,
    components: [{ id: 'root', component: 'TextField', label: 'Input', value: path('/input') }] } }];
  for (const interactive of [false, true]) for (const mode of ['card', 'tab']) {
    const markup = render(A2UICard, { node: { id: 'doc', label: 'Persisted', prefab: { type: 'a2ui', payload } }, mode, interactive,
      host: { exec() { assert.fail('No execution during hydration'); },
        getNodeState() { assert.fail('No side effects during server rendering'); }, setNodeState() { assert.fail('No writes during rendering'); } },
      actions: {}, WebPortal: () => null });
    assert.match(markup, /Loading saved state/);
    assert.doesNotMatch(markup, /Reset/);
    assert.equal(markup.includes("<header "), mode === "card");
    assert.doesNotMatch(markup, /<form |value="text"/);
  }
});
