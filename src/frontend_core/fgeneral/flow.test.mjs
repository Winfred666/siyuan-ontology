import assert from 'node:assert/strict';
import test from 'node:test';
import { CARD_MIN, FRAME_MIN, compactFrame, layoutCanvas, projectGraph, nodeGeometry, resizeFrame } from './flow.ts';

const ports = { actions: { openNode() {}, openInTab() {} }, resize() {} };

test('cards retain the resize minimum and frames derive their size from children without mutating saved geometry', () => {
  const graph = {
    nodes: [{ id: 'frame', label: 'Frame' }, { id: 'plain', label: 'Plain', parentId: 'frame' },
      { id: 'openui', label: 'Dashboard.openui', prefab: { type: 'openui', source: '', blockId: 'block' } }],
    edges: [], geometry: Object.fromEntries(['frame', 'plain', 'openui'].map(id => [id, { x: 20, y: 40, width: 1, height: 1 }])),
  };
  const before = structuredClone(graph.geometry);
  const { nodes } = projectGraph(graph, ports);
  for (const node of nodes.filter(node => node.type !== 'frame')) {
    assert.equal(node.width, CARD_MIN.width);
    assert.equal(node.height, CARD_MIN.height);
  }
  const frame = nodes.find(node => node.id === 'frame');
  const child = nodes.find(node => node.id === 'plain');
  assert.ok(frame.width >= child.position.x + child.width + 20);
  assert.ok(frame.height >= child.position.y + child.height + 20);
  assert.equal(nodes.find(node => node.id === 'frame').type, 'frame');
  assert.deepEqual(graph.geometry, before);
  assert.deepEqual(Object.keys(nodeGeometry(nodes, new Set(['plain'])).plain).sort(), ['height', 'width', 'x', 'y']);
});

test('non-view leaves default to the minimum while saved geometry and OpenUI defaults are unchanged', () => {
  assert.deepEqual(CARD_MIN, { width: 60, height: 60 });
  const geometry = { saved: { x: 30, y: 40, width: 500, height: 350 } };
  const { nodes } = projectGraph({ nodes: [{ id: 'saved', label: 'Saved' }, { id: 'plain', label: 'Plain' },
    { id: 'openui', label: 'Dashboard.openui', prefab: { type: 'openui', source: '', blockId: 'block' } }], edges: [], geometry }, ports);
  for (const [id, width, height] of [['saved', 500, 350], ['plain', 60, 60], ['openui', 480, 320]]) {
    const node = nodes.find(node => node.id === id);
    assert.equal(node.width, width);
    assert.equal(node.height, height);
  }
  assert.deepEqual(nodes.find(node => node.id === 'saved').position, { x: 30, y: 40 });
});

test('saved and newly projected siblings are separated without changing non-overlapping saved positions', () => {
  const graph = { nodes: ['a', 'b', 'c'].map(id => ({ id, label: id })), edges: [],
    geometry: { a: { x: 0, y: 0, width: 280, height: 160 }, c: { x: 900, y: -600, width: 280, height: 160 } } };
  const { nodes } = projectGraph(graph, ports);
  for (const a of nodes) for (const b of nodes) if (a.id !== b.id) {
    assert.ok(a.position.x + a.width + 20 <= b.position.x || b.position.x + b.width + 20 <= a.position.x ||
      a.position.y + a.height + 20 <= b.position.y || b.position.y + b.height + 20 <= a.position.y);
  }
  assert.deepEqual(nodes.find(node => node.id === 'c').position, { x: 900, y: -600 });
});

const node = (id, x, y, parentId) => ({ id, parentId, position: { x, y }, width: 280, height: 160, data: {} });
const separated = (a, b) => a.position.x + a.width + 20 <= b.position.x || b.position.x + b.width + 20 <= a.position.x ||
  a.position.y + a.height + 20 <= b.position.y || b.position.y + b.height + 20 <= a.position.y;

test('drag and resize keep the edited card pinned and separate its siblings on both vertical sides', () => {
  for (const y of [-80, 80]) {
    const original = [node('edited', 0, 400), node('neighbor', 0, 0)];
    const before = structuredClone(original);
    const edits = { edited: { x: 0, y, width: 400, height: 240 } };
    const next = layoutCanvas(original, edits);
    assert.deepEqual(next[0].position, { x: 0, y });
    assert.equal(next[0].height, 240);
    assert.ok(separated(...next));
    assert.equal(Math.sign(next[1].position.y - y), Math.sign(-y));
    assert.deepEqual(original, before);
  }
});

test('nested frames rebase upward moves without flipping world coordinates and survive persistence', () => {
  const nodes = [node('root', 500, 600), node('frame', 24, 64, 'root'),
    node('child', 24, 64, 'frame'), node('sibling', 500, 64, 'frame')];
  const next = layoutCanvas(nodes, { child: { x: -76, y: -136, width: 280, height: 160 } });
  const [root, frame, child, sibling] = next;
  assert.equal(root.position.x + frame.position.x + child.position.x, 500 + 24 - 76);
  assert.equal(root.position.y + frame.position.y + child.position.y, 600 + 64 - 136);
  assert.equal(root.position.y + frame.position.y + sibling.position.y, 600 + 64 + 64);
  for (const [parent, children] of [[root, [frame]], [frame, [child, sibling]]]) {
    for (const child of children) {
      assert.ok(child.position.x >= 20 && child.position.y >= 52);
      assert.ok(parent.width >= child.position.x + child.width + 20);
      assert.ok(parent.height >= child.position.y + child.height + 20);
    }
  }
  const graph = { nodes: next.map(({ id, parentId }) => ({ id, parentId, label: id })), edges: [],
    geometry: nodeGeometry(next, new Set(next.map(n => n.id))) };
  assert.deepEqual(nodeGeometry(projectGraph(graph, ports).nodes, new Set(next.map(n => n.id))), graph.geometry);
});

test('new frame nodes get isolated bottom-right positions before projection, preserve saved nodes and persist', () => {
  const graph = { nodes: [{ id: 'frame', label: 'Frame' }, ...['a-new', 'b-new', 'z-old'].map(id =>
    ({ id, label: id, parentId: 'frame' }))], edges: [], geometry: {
    frame: { x: 800.25, y: -200.75, width: 600, height: 400 }, 'z-old': { x: 320.5, y: 180.5, width: 180, height: 100 },
  } };
  const before = structuredClone(graph);
  const { nodes } = projectGraph(graph, ports);
  assert.deepEqual(nodes.find(n => n.id === 'a-new').position, { x: 540, y: 320 });
  assert.deepEqual(nodes.find(n => n.id === 'b-new').position, { x: 620, y: 400 });
  assert.deepEqual(nodes.find(n => n.id === 'z-old').position, { x: 320.5, y: 180.5 });
  assert.deepEqual(nodes.find(n => n.id === 'frame').position, { x: 800.25, y: -200.75 });
  assert.deepEqual(projectGraph({ ...graph, nodes: [...graph.nodes].reverse() }, ports).nodes, nodes);
  const linked = { ...graph, edges: [{ id: 'reference:a-new:z-old', source: 'a-new', target: 'z-old' }] };
  assert.deepEqual(projectGraph(linked, ports).nodes, nodes);
  const geometry = { ...graph.geometry, ...nodeGeometry(nodes, new Set(['a-new', 'b-new'])) };
  assert.deepEqual(projectGraph({ ...graph, geometry }, ports).nodes, nodes);
  assert.deepEqual(graph, before);
});

test('root documents use the same fixed bottom-right rule and an empty frame starts below its header', () => {
  const graph = { nodes: ['a-new', 'z-old'].map(id => ({ id, label: id })), edges: [],
    geometry: { 'z-old': { x: 500, y: 620, width: 280, height: 160 } } };
  assert.deepEqual(projectGraph(graph, ports).nodes.find(n => n.id === 'a-new').position, { x: 800, y: 800 });
  const empty = { nodes: [{ id: 'frame', label: 'Frame' }, { id: 'child', label: 'Child', parentId: 'frame' }], edges: [], geometry: {} };
  assert.deepEqual(projectGraph(empty, ports).nodes.find(n => n.id === 'child').position, { x: 20, y: 60 });
});

const nested = {
  nodes: [{ id: 'outer' }, { id: 'inner', parentId: 'outer' },
    ...['a', 'b', 'c'].map(id => ({ id, parentId: 'inner' }))],
  edges: [],
  geometry: {
    outer: { x: -200, y: 100, width: 900, height: 640 },
    inner: { x: 120, y: 200, width: 600, height: 360 },
    ...Object.fromEntries(['a', 'b', 'c'].map((id, index) => [id, { x: 80 + 160 * index, y: 120, width: 140, height: 120 }])),
  },
};
const saved = nodes => nodeGeometry(nodes, new Set(nodes.map(node => node.id)));

test('only Compact removes frame slack, rebasing direct children without moving descendants', () => {
  const { nodes } = projectGraph(nested, ports);
  assert.deepEqual(saved(nodes), nested.geometry);
  assert.deepEqual(saved(layoutCanvas(nodes, { c: { ...nested.geometry.c, width: 80 } })).inner, nested.geometry.inner);
  const inner = layoutCanvas(nodes, compactFrame(nodes, 'inner'));
  assert.deepEqual(saved(inner).outer, nested.geometry.outer);
  assert.deepEqual(saved(inner).inner, { x: 180, y: 268, width: 500, height: 192 });
  const both = layoutCanvas(inner, compactFrame(inner, 'outer'));
  const geometry = saved(both);
  assert.deepEqual(geometry.outer, { x: -40, y: 316, width: 540, height: 264 });
  for (const axis of ['x', 'y']) for (const id of ['a', 'b', 'c']) {
    const world = map => map.outer[axis] + map.inner[axis] + map[id][axis];
    assert.equal(world(geometry), world(nested.geometry));
  }
  assert.deepEqual(saved(projectGraph({ ...nested, geometry }, ports).nodes), geometry);
});

test('top-left resize keeps the opposite corner anchored and reflows before shrinking', () => {
  const { nodes } = projectGraph(nested, ports);
  const expanded = resizeFrame(nodes, 'inner', { x: 60, y: 120, width: 660, height: 440 });
  assert.deepEqual(expanded.a, { ...nested.geometry.a, x: 140, y: 200 });
  const wrapped = resizeFrame(nodes, 'inner', { x: 320, y: 200, width: 400, height: 360 });
  assert.equal(wrapped.inner.width, 400);
  assert.equal(wrapped.c.width, 140);
  assert.ok(wrapped.b.y > wrapped.a.y);
  const edits = resizeFrame(nodes, 'outer', { x: 380, y: 560, ...FRAME_MIN });
  assert.deepEqual(edits.outer, { x: 340, y: 488, width: 360, height: 252 });
  assert.deepEqual(edits.inner, { x: 20, y: 52, ...FRAME_MIN });
  const next = layoutCanvas(nodes, edits);
  const leaves = next.filter(item => item.type === 'canvas');
  for (const leaf of leaves) {
    assert.equal(leaf.parentId, 'inner');
    assert.ok(leaf.width >= CARD_MIN.width && leaf.width < 140 && leaf.height >= CARD_MIN.height);
    assert.ok(leaf.position.x >= 20 && leaf.position.x + leaf.width <= FRAME_MIN.width - 20);
    assert.ok(leaf.position.y >= 52 && leaf.position.y + leaf.height <= FRAME_MIN.height - 20);
    for (const other of leaves) if (other !== leaf) assert.ok(separated(leaf, other));
  }
  assert.deepEqual(saved(projectGraph({ ...nested, geometry: saved(next) }, ports).nodes), saved(next));
  assert.deepEqual(saved(nodes), nested.geometry);
});

test('edge pressure stops at card minima without moving the other edge or changing frame height', () => {
  const graph = { nodes: [{ id: 'frame' }, ...['a', 'b', 'c', 'd'].map(id => ({ id, parentId: 'frame' }))], edges: [],
    geometry: { frame: { x: 200, y: 100, width: 640, height: 180 },
      ...Object.fromEntries(['a', 'b', 'c', 'd'].map((id, i) => [id, { x: 20 + 140 * i, y: 52, width: 120, height: 80 }])) } };
  const { nodes } = projectGraph(graph, ports);
  const edits = resizeFrame(nodes, 'frame', { x: 520, y: 100, ...FRAME_MIN });
  assert.deepEqual(edits.frame, { x: 500, y: 100, width: 340, height: 180 });
  for (const id of ['a', 'b', 'c', 'd']) assert.equal(edits[id].width, CARD_MIN.width);
});
