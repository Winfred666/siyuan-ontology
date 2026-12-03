import assert from 'node:assert/strict';
import test from 'node:test';
import { projectGraph, nodeGeometry } from './flow.ts';

const ports = { actions: { openNode() {}, openInTab() {} }, WebPortal() { return null; }, resize() {} };

test('every canvas node gets the existing resize minimum without mutating saved geometry', () => {
  const graph = {
    nodes: [{ id: 'frame', label: 'Frame' }, { id: 'plain', label: 'Plain', parentId: 'frame' },
      { id: 'a2ui', label: 'Dashboard.a2ui', prefab: { type: 'a2ui', payload: '' } }],
    edges: [], geometry: Object.fromEntries(['frame', 'plain', 'a2ui'].map(id => [id, { x: 20, y: 40, width: 1, height: 1 }])),
  };
  const before = structuredClone(graph.geometry);
  const { nodes } = projectGraph(graph, ports);
  for (const node of nodes) {
    assert.equal(node.width, 160);
    assert.equal(node.height, 100);
    assert.deepEqual(node.position, { x: 20, y: 40 });
  }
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
