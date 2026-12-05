import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutCanvas, projectGraph, nodeGeometry, FRAME_BODY_HEIGHT, CELL } from './flow.ts';

const ports = { actions: { openNode() {}, openInTab() {} }, WebPortal() { return null; }, resize() {} };

test('cards retain the resize minimum and frames reserve a body strip and derive their size from children without mutating saved geometry', () => {
  const graph = {
    nodes: [{ id: 'frame', label: 'Frame' }, { id: 'plain', label: 'Plain', parentId: 'frame' },
      { id: 'a2ui', label: 'Dashboard.a2ui', prefab: { type: 'a2ui', payload: '' } }],
    edges: [], geometry: Object.fromEntries(['frame', 'plain', 'a2ui'].map(id => [id, { x: 20, y: 40, width: 1, height: 1 }])),
  };
  const before = structuredClone(graph.geometry);
  const { nodes } = projectGraph(graph, ports);
  for (const node of nodes.filter(node => node.type !== 'frame')) {
    assert.equal(node.width, 160);
    assert.equal(node.height, 100);
  }
  const frame = nodes.find(node => node.id === 'frame');
  const child = nodes.find(node => node.id === 'plain');
  assert.ok(frame.width >= child.position.x + child.width + 20);
  assert.ok(child.position.y >= FRAME_BODY_HEIGHT + CELL);
  assert.ok(frame.height >= child.position.y + child.height + 20);
  assert.equal(nodes.find(node => node.id === 'frame').type, 'frame');
  assert.deepEqual(graph.geometry, before);
  assert.deepEqual(Object.keys(nodeGeometry(nodes, new Set(['plain'])).plain).sort(), ['height', 'width', 'x', 'y']);
});

test('normal saved geometry and existing default card sizes are unchanged', () => {
  const geometry = { saved: { x: 30, y: 40, width: 500, height: 350 } };
  const { nodes } = projectGraph({ nodes: [{ id: 'saved', label: 'Saved' }, { id: 'plain', label: 'Plain' },
    { id: 'a2ui', label: 'Dashboard.a2ui', prefab: { type: 'a2ui', payload: '' } }], edges: [], geometry }, ports);
  for (const [id, width, height] of [['saved', 500, 350], ['plain', 280, 160], ['a2ui', 480, 320]]) {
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
      assert.ok(child.position.x >= 20 && child.position.y >= FRAME_BODY_HEIGHT + CELL);
      assert.ok(parent.width >= child.position.x + child.width + 20);
      assert.ok(parent.height >= child.position.y + child.height + 20);
    }
  }
  const graph = { nodes: next.map(({ id, parentId }) => ({ id, parentId, label: id })), edges: [],
    geometry: nodeGeometry(next, new Set(next.map(n => n.id))) };
  assert.deepEqual(nodeGeometry(projectGraph(graph, ports).nodes, new Set(next.map(n => n.id))), graph.geometry);
});
