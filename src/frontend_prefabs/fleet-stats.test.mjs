import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const hookUrl = moduleUrl(`export let data; export function setData(value) { data = value; }
export function usePrefabRead() { return { data, loading: false, error: '', refresh() {} }; }`);
const cache = new Map();
function frontendModule(path) {
  if (cache.has(path)) return cache.get(path);
  let source = readFileSync(new URL(path, import.meta.url), 'utf8');
  if (path.endsWith('FleetStats.tsx')) {
    const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const hook = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'usePrefabRead');
    source = source.slice(0, hook.pos) + `\nimport { usePrefabRead } from ${JSON.stringify(hookUrl)};\n` + source.slice(hook.end);
  }
  const code = path.endsWith('.json') ? `export default ${source}` : ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replace(/import ['"][^'"\n]+\.css['"];?/g, '').replace(/from ['"]([^'"\n]+)['"]/g, (_, specifier) => {
    if (specifier === hookUrl) return `from ${JSON.stringify(hookUrl)}`;
    if (!specifier.startsWith('.')) return `from ${JSON.stringify(import.meta.resolve(specifier))}`;
    const target = new URL(specifier, new URL(path, import.meta.url));
    const file = specifier.endsWith('.json') ? target : ['.ts', '.tsx'].map(ext => new URL(target.href + ext)).find(existsSync);
    return `from ${JSON.stringify(frontendModule(file.href))}`;
  });
  const url = moduleUrl(code);
  cache.set(path, url);
  return url;
}
const { setData } = await import(hookUrl);
const { fleetHistory } = await import(frontendModule('./FleetStats.tsx'));
const { FleetStatsCard } = await import(frontendModule('./FleetStats.tsx'));
const snapshot = machine => fleetHistory([{ timestamp: '2026-12-04T16:00:00Z', machines: { mac: { status: 'online', ...machine } } }], 'mac');
const populated = snapshot({ cpu: 12.3, memory: { pct: 42.1 }, disk: { '/': { pct: 61.2 }, '/extra': { pct: 99 } },
  gpu: { primary: { util_pct: 33.3 }, secondary: { util_pct: 98 } } });
const renderFleet = mode => renderToStaticMarkup(createElement(FleetStatsCard, { machine: 'mac', mode }));
const labels = markup => [...markup.matchAll(/class="okf-fleet-reading" role="group" aria-label="([^"]+)"/g)].map(match => match[1]);

test('card has four short plain readings using the first GPU and current values', () => {
  setData(populated);
  const markup = renderFleet('card');
  assert.deepEqual(labels(markup), ['Memory: 42.1%', 'Disk: 61.2%', 'GPU: 33.3%', 'CPU: 12.3%']);
  assert.equal(markup.replace(/<[^>]*>/g, ''), 'M42.1%D61.2%G33.3%C12.3%');
  assert.doesNotMatch(markup, /<svg|<circle|<strong|<b[ >]/);
  assert.doesNotMatch(markup, /history|okf-fleet-metric|Refresh fleet|98.0%|99.0%/);
});

test('absent GPU and other missing metrics are unavailable, while real zero stays a percentage', () => {
  setData(snapshot({ cpu: 0, memory: { pct: 21 } }));
  const markup = renderFleet('card');
  assert.deepEqual(labels(markup), ['Memory: 21.0%', 'Disk: Unavailable', 'GPU: Unavailable', 'CPU: 0.0%']);
  assert.equal((markup.match(/>N\/A</g) ?? []).length, 2);

  setData(snapshot({}));
  assert.deepEqual(labels(renderFleet('card')), ['Memory: Unavailable', 'Disk: Unavailable', 'GPU: Unavailable', 'CPU: Unavailable']);
  setData(snapshot({ gpu: { primary: { util_pct: null }, secondary: { util_pct: 98 } } }));
  assert.ok(labels(renderFleet('card')).includes('GPU: Unavailable'));
});

test('tab retains every metric, history graphs, details and controls', () => {
  setData(populated);
  const markup = renderFleet('tab');
  assert.deepEqual(labels(markup), []);
  assert.equal((markup.match(/class="okf-fleet-metric"/g) ?? []).length, 5);
  for (const label of ['Refresh fleet', 'Show history', 'CPU history', 'RAM history', '/ history', 'GPU primary history', 'GPU secondary history']) {
    assert.ok(markup.includes(`aria-label="${label}"`), label);
  }
  assert.match(markup, /Sample 2026-12-04T16:00:00Z/);
});

const { DocumentIconRenderer } = await import(frontendModule('../frontend_core/fcomponent/document-icon.tsx'));
const { createPrefabLibraries, setPrefabLibraries } = await import(frontendModule('../frontend_core/fcomponent/prefab-library.tsx'));
const modules = await Promise.all(['FleetStats', 'Text', 'FileExplorer'].map(name => import(frontendModule(`./${name}.tsx`))));
setPrefabLibraries(createPrefabLibraries({ components: modules.map(module => module.default) }, modules.filter(module => module.compact).map(module => module.default)));
const { openuiIconView } = await import(frontendModule('../frontend_core/fcomponent/openui-library.tsx'));
const renderIcon = element => renderToStaticMarkup(createElement(DocumentIconRenderer, {
  value: ({ icon, size, className }) => createElement('svg', { 'data-native-icon': icon, width: size, className }),
}, element));

test('FleetStatsCard compact shows machine name next to 12px device icon above readings', () => {
  setData(populated);
  const markup = renderIcon(createElement(FleetStatsCard, { machine: 'mac', mode: 'card', compact: true, icon: 'computer' }));
  assert.deepEqual(labels(markup), ['Memory: 42.1%', 'Disk: 61.2%', 'GPU: 33.3%', 'CPU: 12.3%']);
  assert.match(markup, /<div class="okf-fleet-device"><svg data-native-icon="computer" width="12"[^>]*><\/svg><span class="okf-fleet-machine">mac<\/span><\/div><div class="okf-fleet-summary">/);
});

test('openuiIconView renders standalone and stacked FleetStats and falls back to default icon for non-compact prefabs', () => {
  setData(populated);
  for (const source of ['root = FleetStats("mac", "aliyun")', 'root = Stack([Text("Ignored"), FleetStats("mac", "aliyun"), FileExplorer("mac", "/")])']) {
    const markup = renderIcon(openuiIconView({ id: 'node', label: 'Device', icon: 'computer', prefab: { type: 'openui', blockId: 'b', source } }, {}));
    assert.deepEqual(labels(markup), ['Memory: 42.1%', 'Disk: 61.2%', 'GPU: 33.3%', 'CPU: 12.3%']);
    assert.match(markup, /data-native-icon="computer" width="12"/);
    assert.match(markup, />mac</);
    assert.doesNotMatch(markup, /Ignored|Loading files/);
  }
  assert.equal(openuiIconView({ id: 'plain', label: 'Plain', icon: 'computer' }, {}), undefined);
  for (const source of ['root = FileExplorer("mac", "/")', 'root = Stack([FileExplorer("mac", "/")])', 'root = Text("FleetStats(mac)")', 'root = Stack([Text("FleetStats(mac)")])']) {
    const markup = renderIcon(openuiIconView({ id: 'node', label: 'Other', icon: 'computer', prefab: { type: 'openui', blockId: 'other', source } }, {}));
    assert.deepEqual(labels(markup), []);
    assert.match(markup, /data-native-icon="computer" width="40"/);
    assert.doesNotMatch(markup, /okf-fleet-stats|Loading files/);
    assert.doesNotMatch(markup, /<div(?![^>]*\bhidden\b)[^>]*class="okf-compact-content"/);
  }
});
