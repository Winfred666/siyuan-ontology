import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const hookUrl = moduleUrl(`export let data; export function setData(value) { data = value; }
export function usePrefabRead() { return { data, loading: false, error: '', refresh() {} }; }`);
const flowUrl = moduleUrl(`export const Position = { Top: 'top', Right: 'right', Bottom: 'bottom', Left: 'left' };
export const Handle = () => null; export const NodeResizer = () => null;
export const useInternalNode = () => ({ internals: { positionAbsolute: { x: 0, y: 0 } }, width: 160, height: 100 });
export const useOptionsStore = select => select({ panZoom: {}, fitViewQueued: false });
export const useViewportStore = select => select({ width: 1000, height: 600, transform: [0, 0, 1] });
export const useNodesStore = select => select({ parentLookup: new Map() });`);
const cache = new Map();
function frontendModule(path) {
  if (cache.has(path)) return cache.get(path);
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const code = path.endsWith('.json') ? `export default ${source}` : ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replace(/import ['"][^'"\n]+\.scss['"];?/g, '').replace(/from ['"]([^'"\n]+)['"]/g, (_, specifier) => {
    if (specifier === './use-prefab-read') return `from ${JSON.stringify(hookUrl)}`;
    if (specifier === '@xyflow/react') return `from ${JSON.stringify(flowUrl)}`;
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
const { fleetHistory } = await import(frontendModule('./fleet-stats-model.ts'));
const { FleetStatsCard } = await import(frontendModule('./fleet-stats.tsx'));
const { CanvasCard } = await import(frontendModule('./canvas-card.tsx'));
const snapshot = machine => fleetHistory([{ timestamp: '2026-12-04T16:00:00Z', machines: { mac: { status: 'online', ...machine } } }], 'mac');
const populated = snapshot({ cpu: 12.3, memory: { pct: 42.1 }, disk: { '/': { pct: 61.2 }, '/extra': { pct: 99 } },
  gpu: { primary: { util_pct: 33.3 }, secondary: { util_pct: 98 } } });
const renderFleet = mode => renderToStaticMarkup(createElement(FleetStatsCard, { nodeId: 'fleet', mode, host: {} }));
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

const actions = { openNode() {}, openInTab() {}, async copyNodeUri() {} };
const renderCard = (nodeType, options = {}) => renderToStaticMarkup(createElement(CanvasCard, {
  id: 'fleet', type: 'canvas', width: 160, height: 100, selected: false, dragging: false,
  data: { record: { id: 'fleet', label: 'Mac Fleet', nodeType }, actions, host: {},
    WebPortal: () => null, DocumentEditor: () => null, resize() {} }, ...options,
}));

test('small Fleet stays visible; collapsed frames and compact document cards keep bodies hidden', () => {
  setData(populated);
  const markup = renderCard('fleet_stats');
  assert.equal(labels(markup).length, 4);
  assert.equal((markup.match(/aria-label="Fleet statistics"/g) ?? []).length, 1);
  assert.doesNotMatch(markup, /hidden=""|okf-icon-card/);
  assert.match(markup, /aria-label="Open in tab"/);
  const frame = renderCard('fleet_stats', { type: 'frame' });
  assert.match(frame, /okf-frame-summary/);
  assert.doesNotMatch(frame, /okf-card-content|Fleet statistics/);
  const document = renderCard('document');
  assert.match(document, /okf-icon-card/);
  assert.match(document, /class="okf-card-content" hidden=""/);
});
