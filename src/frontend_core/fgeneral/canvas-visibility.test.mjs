import assert from 'node:assert/strict';
import test from 'node:test';
import { frameContents, intersectsViewport, maskCanvas } from './canvas-visibility.ts';
import { nodeGeometry } from './flow.ts';
import { linkedTargets } from './linked-targets.ts';

const viewport = (zoom = 1, tx = 0, ty = 0) => ({ width: 1000, height: 600, transform: [tx, ty, zoom] });
const bounds = { x: 10, y: 10, width: 640, height: 360 };

test('frame detail requires intersection and both inclusive screen thresholds, not world dimensions', () => {
  assert.equal(frameContents(viewport(.5), bounds), true);
  assert.equal(frameContents(viewport(.499), bounds), false);
  assert.equal(frameContents(viewport(), { ...bounds, width: 319 }), false);
  assert.equal(frameContents(viewport(), { ...bounds, height: 179 }), false);
  assert.equal(frameContents(viewport(), { ...bounds, width: 320, height: 180 }), true);
  for (const [x, y] of [[-640, 0], [1000, 0], [0, -360], [0, 600]]) {
    assert.equal(frameContents(viewport(), { ...bounds, x, y }), false);
  }
  assert.equal(frameContents(viewport(), { ...bounds, x: -639, y: -359 }), true);
  assert.equal(frameContents(viewport(.5, -325, -185), bounds), false);
  assert.equal(frameContents({ ...viewport(), width: 0 }, bounds), false);
});

test('body intersection has no frame threshold and follows native pan/zoom and absolute bounds', () => {
  assert.equal(intersectsViewport(viewport(.01), bounds), true);
  assert.equal(intersectsViewport(viewport(), { ...bounds, width: 0 }), false);
  assert.equal(intersectsViewport(viewport(1, -650), bounds), false);
  assert.equal(intersectsViewport(viewport(1, -649), bounds), true);
  assert.equal(intersectsViewport(viewport(1, 0, -370), bounds), false);
});

const node = (id, type = 'canvas', parentId) => ({
  id, type, parentId, data: { record: { id, label: id } }, selected: true,
  position: { x: 20, y: 60 }, width: 640, height: 360,
});
const nodes = [node('root', 'frame'), node('nested', 'frame', 'root'), node('doc', 'canvas', 'nested'),
  node('peer', 'canvas', 'root'), node('outside'), node('sibling', 'canvas', 'nested'), node('outside2')];
const edges = [
  { id: 'child', source: 'doc', target: 'peer' }, { id: 'root', source: 'root', target: 'outside' },
  { id: 'nested', source: 'nested', target: 'outside' }, { id: 'missing', source: 'missing', target: 'outside' },
  { id: 'rootcard', source: 'outside', target: 'outside2' }, { id: 'local', source: 'doc', target: 'sibling' },
  { id: 'frames', source: 'root', target: 'nested' },
];

test('an active drag stays visible and selected while edge-pan moves its ancestors out of view', () => {
  const dragging = nodes.map(n => n.id === 'doc' ? { ...n, dragging: true } : n);
  const display = maskCanvas(dragging, edges, new Set()).nodes.find(n => n.id === 'doc');
  assert.equal(display.data.masked, false);
  assert.equal(display.selected, true);
  assert.equal(maskCanvas(nodes, edges, new Set()).nodes.find(n => n.id === 'doc').data.masked, true);
});

test('temporary neighbors reuse originals, deduplicate cross-folder links and require the active selection', () => {
  assert.deepEqual(linkedTargets(nodes, edges), []);
  assert.deepEqual(linkedTargets(nodes, edges, 'doc').map(node => node.id), ['peer']);
  assert.deepEqual(linkedTargets(nodes, [...edges, ...edges], 'doc').map(node => node.id), ['peer']);
  assert.deepEqual(linkedTargets(nodes, edges, 'outside').map(node => node.id), ['nested']);
  assert.deepEqual(linkedTargets(nodes.map(node => ({ ...node, selected: false })), edges, 'doc'), []);
  assert.deepEqual(linkedTargets(maskCanvas(nodes, edges, new Set()).nodes, edges, 'doc'), []);
  assert.equal(linkedTargets(nodes, edges, 'doc')[0], nodes.find(node => node.id === 'peer'));
});

test('a collapsed ancestor masks every depth even when the nested frame itself reaches the threshold', () => {
  const before = structuredClone(nodes);
  const display = maskCanvas(nodes, edges, new Set(['nested']));
  assert.equal(display.nodes[0].data.contentsVisible, false);
  for (const item of display.nodes.slice(1, 4)) {
    assert.equal(item.data.masked, true);
    assert.equal(item.data.contentsVisible, false);
    assert.equal(item.hidden, undefined);
    for (const key of ['selected', 'selectable', 'draggable', 'focusable']) assert.equal(item[key], false);
    assert.equal(item.style.visibility, 'hidden');
    assert.equal(item.style.pointerEvents, 'none');
    assert.equal(item.domAttributes['aria-hidden'], true);
  }
  assert.deepEqual(display.edges.map(edge => edge.id), ['rootcard']);
  assert.deepEqual(nodes, before);
  assert.deepEqual(nodeGeometry(display.nodes, new Set(nodes.map(node => node.id))),
    nodeGeometry(nodes, new Set(nodes.map(node => node.id))));
});

test('expanded frames drag by header only; collapsed frames, child cards and hidden descendants keep their interaction', () => {
  const original = nodes.toReversed().map(node => node.id === 'doc' ? { ...node, draggable: false } : node);
  const collapsed = maskCanvas(original, edges, new Set(['root']));
  assert.equal(collapsed.nodes.find(node => node.id === 'nested').data.masked, false);
  assert.equal(collapsed.nodes.find(node => node.id === 'nested').data.contentsVisible, false);
  assert.equal(collapsed.nodes.find(node => node.id === 'nested').draggable, undefined);
  assert.equal(collapsed.nodes.find(node => node.id === 'nested').dragHandle, undefined);
  assert.equal(collapsed.nodes.find(node => node.id === 'doc').data.masked, true);
  const display = maskCanvas(original, edges, new Set(['root', 'nested']));
  assert.ok(display.nodes.every(node => !node.data.masked));
  for (const frame of display.nodes.filter(node => node.type === 'frame')) {
    assert.deepEqual([frame.selected, frame.selectable, frame.draggable, frame.focusable, frame.dragHandle], [true, false, undefined, false, '.ontology-card-header']);
    assert.deepEqual(frame.style, { pointerEvents: 'none' });
  }
  assert.equal(display.nodes.find(node => node.id === 'doc').draggable, false);
  assert.equal(display.nodes.find(node => node.id === 'doc').selectable, undefined);
  assert.equal(display.nodes.find(node => node.id === 'doc').dragHandle, undefined);
  assert.deepEqual(display.edges.map(edge => edge.id), ['rootcard', 'local']);
  for (let index = 0; index < original.length; index++) {
    assert.equal(display.nodes[index].position, original[index].position);
    assert.equal(display.nodes[index].parentId, original[index].parentId);
  }
});
