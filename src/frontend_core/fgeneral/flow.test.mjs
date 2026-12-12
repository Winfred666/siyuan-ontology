import assert from 'node:assert/strict';
import test from 'node:test';
import { CARD_MIN, canvasDrop, layoutCanvas, projectGraph, nodeGeometry } from './flow.ts';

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

const node = (id, x, y, parentId) => ({ id, parentId, position: { x, y }, width: 280, height: 160, data: { record: { id } } });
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

test('drag-out rebases the dropped frame once, excluding its own subtree from destinations', () => {
  const nodes = [node('outer', -500, 200), node('parent', 80, 80, 'outer'), node('frame', 380, 60, 'parent'),
    node('inside', 20, 60, 'frame')];
  for (const n of nodes) { n.type = 'frame'; n.data.record = { id: n.id }; }
  nodes[0].width = 900;
  nodes[0].height = 600;
  nodes[2].width = 320;
  nodes[2].height = 240;
  const moved = [nodes[2]];
  const drop = canvasDrop(nodes, moved, { x: -10, y: 420 });
  assert.deepEqual([...drop.moves], [['frame', 'outer']]);
  assert.deepEqual(drop.geometry, { frame: { x: 460, y: 140, width: 320, height: 240 } });
  const root = canvasDrop(nodes, [{ ...nodes[2], position: { x: -200, y: 60 } }], { x: -590, y: 350 });
  assert.deepEqual([...root.moves], [['frame', undefined]]);
  assert.deepEqual(root.geometry.frame, { x: -620, y: 340, width: 320, height: 240 });
});

test('a release on the current background only saves local geometry', () => {
  const nodes = [node('root', 500, 200), node('child', 120, 80, 'root')];
  nodes[0].type = 'frame';
  nodes[1].data.record = { id: 'child' };
  for (const moved of nodes) {
    const drop = canvasDrop(nodes, [moved], { x: 640, y: 300 });
    assert.equal(drop.moves.size, 0);
    assert.deepEqual(drop.geometry, nodeGeometry(nodes, new Set([moved.id])));
  }
});

test('one cursor promotes a sibling leaf and preserves mixed-parent offsets through layout and reload', () => {
  const outer = { ...node('outer', 100, 80), type: 'frame', width: 900, height: 700 };
  const leaf = node('leaf', 360, 200, 'outer');
  const group = [node('nested', 460, 250, 'outer'), node('root', 380, 260)];
  const nodes = [outer, leaf, ...group];
  const { moves, geometry } = canvasDrop(nodes, group, { x: 600, y: 360 });
  assert.deepEqual([...moves], [['nested', 'leaf'], ['root', 'leaf']]);
  const graph = { edges: [], geometry: { ...nodeGeometry(nodes, new Set(nodes.map(n => n.id))), ...geometry },
    nodes: nodes.map(({ id, parentId }) => ({ id, label: id, parentId: moves.get(id) ?? parentId })) };
  const saved = projectGraph(graph, ports).nodes;
  assert.equal(saved.find(n => n.id === 'leaf').type, 'frame');
  for (const [id, x, y] of [['nested', 560, 330], ['root', 380, 260]]) {
    const child = saved.find(n => n.id === id);
    assert.deepEqual(child.position, { x: geometry[id].x, y: geometry[id].y });
    assert.equal(child.position.x + geometry.leaf.x + outer.position.x, x);
    assert.equal(child.position.y + geometry.leaf.y + outer.position.y, y);
  }
});

test('only a small center hit adopts into a leaf or collapsed frame; masked children never accept', () => {
  const outer = { ...node('outer', 0, 0), type: 'frame', width: 1000, height: 800 };
  const moved = node('root', 180, 160);
  for (const type of ['frame', 'canvas']) {
    const target = { ...node('target', 100, 100, 'outer'), type };
    target.data.contentsVisible = false;
    const hidden = node('hidden', 40, 0, 'target');
    hidden.data.masked = true;
    const nodes = [outer, target, hidden, moved];
    const parent = (dx, zoom) => canvasDrop(nodes, [moved], { x: 240 + dx, y: 180 }, zoom).moves.get('root');
    assert.equal(parent(11, .5), 'target');
    assert.equal(parent(13, .5), 'outer');
    assert.equal(parent(40, .5), 'outer');
    assert.equal(parent(4, 2), 'outer');
  }
});
