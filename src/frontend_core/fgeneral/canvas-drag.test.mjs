import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('./canvas-drag.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replace(/from "([^"]+)"/g, (_, name) => 'from ' + JSON.stringify(import.meta.resolve(name.startsWith(".") ? name + ".ts" : name)));
const { canvasSelection, dragRoots, edgePan, translateSelection } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('a selected member and the group handle resolve the same selection; an unselected member resolves itself', () => {
    const nodes = ['a', 'b', 'other'].map((id, i) => ({ id, selected: i < 2, position: { x: i * 81, y: i * 53 }, data: {} }));
    nodes.push({ ...nodes[0], id: 'hidden', hidden: true });
    assert.deepEqual(canvasSelection(nodes, 'a'), nodes.slice(0, 2));
    assert.deepEqual(canvasSelection(nodes), nodes.slice(0, 2));
    assert.deepEqual(canvasSelection(nodes, 'other'), [nodes[2]]);
    const moved = translateSelection(nodes.slice(0, 2), { x: 53, y: 47 }, [20, 20]);
    assert.deepEqual(moved.map(n => n.position), [{ x: 60, y: 40 }, { x: 141, y: 93 }]);
});

test('edge auto-pan is inward-only and has no velocity outside the viewport', () => {
    const bounds = { left: 0, top: 0, right: 400, bottom: 300 };
    assert.deepEqual(edgePan({ x: 200, y: 150 }, bounds, 20), { x: 0, y: 0 });
    assert.ok(edgePan({ x: 399, y: 150 }, bounds, 20).x < 0);
    assert.ok(edgePan({ x: 1, y: 150 }, bounds, 20).x > 0);
    assert.ok(edgePan({ x: 200, y: 299 }, bounds, 20).y < 0);
    assert.deepEqual(edgePan({ x: 401, y: 150 }, bounds, 20), { x: 0, y: 0 });
});

test('a frame drags a selected grandchild through its subtree, never independently', () => {
    const nodes = [{ id: 'frame' }, { id: 'inner', parentId: 'frame' }, { id: 'child', parentId: 'inner' }];
    assert.deepEqual(dragRoots(nodes, [nodes[0], nodes[2]]), [nodes[0]]);
});
