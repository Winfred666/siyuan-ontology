import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const flowUrl = moduleUrl(`export const MarkerType = { ArrowClosed: 'arrowclosed' };
export const Position = { Top: 'top', Right: 'right', Bottom: 'bottom', Left: 'left' };
export const Handle = () => null; export const NodeResizer = () => null;
export const useInternalNode = () => ({ internals: { positionAbsolute: { x: 0, y: 0 } }, width: 160, height: 100 });
export const useOptionsStore = select => select({ panZoom: {}, fitViewQueued: false });
export const useViewportStore = select => select({ width: 1000, height: 600, transform: [0, 0, 1] });`);
const cache = new Map();
function frontendModule(path) {
  if (cache.has(path)) return cache.get(path);
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const code = path.endsWith('.json') ? `export default ${source}` : ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
  }).outputText.replace(/import ['"][^'"\n]+\.scss['"];?/g, '').replace(/from ['"]([^'"\n]+)['"]/g, (_, specifier) => {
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
const { CanvasCard } = await import(frontendModule('./canvas-card.tsx'));
const actions = { openNode() {}, openInTab() {}, async copyNodeUri() {} };
const renderCard = options => renderToStaticMarkup(createElement(CanvasCard, {
  id: 'document', type: 'frame', width: 640, height: 480, selected: true, dragging: false, ...options,
}));

test('frames render their own native body and one header in both disclosure states at normal scale', () => {
  for (const contentsVisible of [false, true]) {
    const data = { record: { id: 'document', label: 'Native frame' }, actions, host: {},
      WebPortal: () => null, DocumentEditor: () => createElement('div', { 'data-native-document': true }, 'Native body'),
      resize() {}, contentsVisible };
    const frame = renderCard({ data });
    assert.match(frame, /data-native-document="true"/);
    assert.equal((frame.match(/class="okf-card-header"/g) ?? []).length, 1);
    assert.match(frame, /data-body-mounted="true"/);
    assert.doesNotMatch(frame, /transform:|zoom:|okf-icon-card|hidden=""/);
    assert.equal(frame.includes('style="height:180px"'), contentsVisible);
  }
});

test('ancestor-masked frames do not mount native bodies or expose interaction', () => {
  const data = { record: { id: 'nested', label: 'Nested' }, actions, host: {},
    WebPortal: () => null, DocumentEditor: () => { throw new Error('Masked body mounted'); },
    resize() {}, masked: true, contentsVisible: false };
  const frame = renderCard({ data });
  assert.match(frame, /inert=""/);
  assert.match(frame, /hidden=""/);
  assert.match(frame, /data-body-mounted="false"/);
});
