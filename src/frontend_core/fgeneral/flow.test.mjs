import assert from 'node:assert/strict';
import test from 'node:test';
import { CARD_MIN, FRAME_MIN, canvasDrop, compactFrame, layoutCanvas, projectGraph, nodeGeometry, resizeFrame } from './flow.ts';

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

test('D2 and OpenUI cards default to view size while plain documents and saved geometry keep their sizes', () => {
  assert.deepEqual(CARD_MIN, { width: 60, height: 60 });
  const geometry = { saved: { x: 30, y: 40, width: 500, height: 350 } };
  const { nodes } = projectGraph({ nodes: [{ id: 'saved', label: 'Saved' }, { id: 'plain', label: 'Plain' },
    { id: 'd2', label: 'Plan', d2: { source: 'a -> b', blockId: 'diagram' } },
    { id: 'openui', label: 'Dashboard.openui', prefab: { type: 'openui', source: '', blockId: 'block' } }], edges: [], geometry }, ports);
  for (const [id, width, height] of [['saved', 500, 350], ['plain', 60, 60], ['openui', 480, 320], ['d2', 480, 320]]) {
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

test('new cards use free space inside saved frames without displacing valid siblings', () => {
  const graph = { nodes: [{ id: 'frame', label: 'Frame' }, ...['a-new', 'b-new', 'z-old'].map(id =>
    ({ id, label: id, parentId: 'frame' }))], edges: [], geometry: {
    frame: { x: 800.25, y: -200.75, width: 600, height: 400 }, 'z-old': { x: 320.5, y: 180.5, width: 180, height: 100 },
  } };
  const before = structuredClone(graph);
  const { nodes } = projectGraph(graph, ports);
  const fresh = nodes.filter(n => n.id.endsWith('-new'));
  assert.ok(separated(...fresh));
  assert.ok(fresh.every(n => n.position.x + n.width <= 580 && n.position.y + n.height <= 380));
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

test('top-left pressure stops at the fixed nested frame, leaves grandchildren untouched and anchors the opposite corner', () => {
  const { nodes } = projectGraph(nested, ports);
  const edits = resizeFrame(nodes, 'outer', { x: 380, y: 560, ...FRAME_MIN });
  assert.deepEqual(edits, {
    outer: { x: 60, y: 308, width: 640, height: 432 },
    inner: { x: 20, y: 52, width: 600, height: 360 },
  });
  const geometry = { ...nested.geometry, ...edits };
  assert.deepEqual(saved(projectGraph({ ...nested, geometry }, ports).nodes), geometry);
  assert.deepEqual(saved(nodes), nested.geometry);
});

test('edge drags wrap fixed cards, stop at the enclosing frame and never grow an untouched axis', () => {
  const { nodes } = projectGraph(nested, ports);
  const expanded = resizeFrame(nodes, 'inner', { x: -100, y: -100, width: 820, height: 660 });
  assert.deepEqual(expanded.inner, { x: 20, y: 52, width: 700, height: 508 });
  assert.deepEqual(expanded.a, { ...nested.geometry.a, x: 180, y: 268 });
  const edits = resizeFrame(nodes, 'inner', { x: 400, y: 200, width: 320, height: 360 });
  assert.deepEqual(edits.inner, { x: 380, y: 200, width: 340, height: 360 });
  const geometry = { ...nested.geometry, ...edits };
  const leaves = projectGraph({ ...nested, geometry }, ports).nodes.filter(n => n.type === 'canvas');
  for (const leaf of leaves) {
    assert.equal(leaf.width, 140);
    assert.equal(leaf.height, 120);
    for (const other of leaves) if (other !== leaf) assert.ok(separated(leaf, other));
  }
});

test('stored escapes and collisions settle in one projection without losing slack or moving a valid sibling', () => {
  const geometry = { ...nested.geometry, a: { x: 220, y: 120, width: 140, height: 120 },
    b: { x: -100, y: -200, width: 140, height: 120 }, c: { x: 1200, y: 900, width: 140, height: 120 } };
  for (const b of [geometry.b, geometry.a]) {
    const { nodes } = projectGraph({ ...nested, geometry: { ...geometry, b } }, ports);
    const fixed = saved(nodes);
    assert.deepEqual(fixed.inner, geometry.inner);
    assert.deepEqual(fixed.a, geometry.a);
    assert.deepEqual(fixed.c, { ...geometry.c, x: 440, y: 220 });
    assert.ok(fixed.b.x >= 20 && fixed.b.y >= 52);
    assert.deepEqual(saved(projectGraph({ ...nested, geometry: fixed }, ports).nodes), fixed);
  }
});

test('infeasible corner drags on a larger group use available rows instead of undoing the resize', () => {
  const cards = Array.from({ length: 15 }, (_, i) => ({ id: String(i), parentId: 'frame' }));
  const graph = { nodes: [{ id: 'frame' }, ...cards], edges: [], geometry: {
    frame: { x: 0, y: 0, width: 920, height: 720 },
    ...Object.fromEntries(cards.map(({ id }, i) => [id, { x: 50 + i % 5 * 160, y: 80 + Math.floor(i / 5) * 160, width: 90, height: 70 }])),
  } };
  const edits = resizeFrame(projectGraph(graph, ports).nodes, 'frame', { x: 0, y: 0, ...FRAME_MIN });
  assert.ok(edits.frame.width < 920 && edits.frame.height < 720);
  for (const { id } of cards) assert.deepEqual([edits[id].width, edits[id].height], [90, 70]);
  assert.deepEqual(saved(projectGraph({ ...graph, geometry: edits }, ports).nodes), edits);
});

test('mixed-parent adoption preserves separated world positions and saves size-only growth through reload', () => {
  const outer = { ...node('outer', 100, 80), type: 'frame', width: 420, height: 300 };
  const leaf = node('leaf', 60, 80, 'outer');
  const frame = { ...node('frame', 240, 220), type: 'frame', width: 400, height: 300 };
  const sibling = node('sibling', 560, 140, 'outer');
  const nodes = [outer, leaf, frame, node('child', 40, 80, 'frame'), sibling];
  const { moves, geometry } = canvasDrop(nodes, [frame, sibling], { x: 300, y: 240 });
  assert.deepEqual([...moves], [['frame', 'leaf'], ['sibling', 'leaf']]);
  assert.deepEqual(geometry.leaf, { x: 60, y: 80, width: 800, height: 380 });
  assert.deepEqual(geometry.outer, { x: 100, y: 80, width: 880, height: 480 });
  const graph = { edges: [], geometry: { ...saved(nodes), ...geometry },
    nodes: nodes.map(({ id, parentId }) => ({ id, label: id, parentId: moves.get(id) ?? parentId })) };
  const reloaded = projectGraph(graph, ports).nodes;
  assert.equal(reloaded.find(n => n.id === 'leaf').type, 'frame');
  assert.deepEqual(saved(reloaded), graph.geometry);
  for (const [id, x, y] of [['frame', 240, 220], ['sibling', 660, 220]]) {
    assert.equal(geometry[id].x + geometry.leaf.x + geometry.outer.x, x);
    assert.equal(geometry[id].y + geometry.leaf.y + geometry.outer.y, y);
  }
});

test('a fully contained seven-card stack expands to feasible bounds and stays separated after resize and reload', () => {
  const cards = Array.from({ length: 7 }, (_, i) => ({ id: String(i), parentId: 'frame' }));
  const graph = { nodes: [{ id: 'frame' }, ...cards], edges: [], geometry: {
    frame: { x: 50, y: 80, width: 320, height: 192 },
    ...Object.fromEntries(cards.map(({ id }) => [id, { x: 20, y: 52, width: 140, height: 120 }])),
  } };
  const check = geometry => {
    const { width, height } = geometry.frame;
    assert.ok(width > 320 || height > 192);
    const reloaded = projectGraph({ ...graph, geometry }, ports).nodes;
    assert.deepEqual(saved(reloaded), geometry);
    const children = reloaded.filter(n => n.parentId === 'frame');
    assert.equal(children.length, cards.length);
    for (const child of children) {
      assert.deepEqual([child.width, child.height], [140, 120]);
      const { x, y } = child.position;
      assert.ok(x >= 20 && y >= 52 && x + 160 <= width && y + 140 <= height);
      for (const other of children) if (other !== child) assert.ok(separated(child, other));
    }
  };
  const stored = structuredClone(graph);
  const { nodes } = projectGraph(graph, ports);
  assert.deepEqual(graph, stored);
  const initial = saved(nodes);
  check(initial);
  const target = { ...initial.frame, width: initial.frame.width + 80 };
  const resized = resizeFrame(nodes, 'frame', target);
  assert.deepEqual(resized.frame, target);
  check(resized);
  const stacked = nodes.map(n => {
    const { x, y, width, height } = graph.geometry[n.id];
    return { ...n, position: { x, y }, width, height };
  });
  check(resizeFrame(stacked, 'frame', { ...graph.geometry.frame, width: 400 }));
});
