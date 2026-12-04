import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('./a2ui-placement.ts', import.meta.url), 'utf8').replace('import { CELL } from "./flow";', 'const CELL = 20;');
const { draftPlacement } = await import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText).toString('base64'));

test('nested frame placement snaps parent-relative coordinates without mutating frame geometry', () => {
    const frames = [{ id: 'outer', type: 'frame' }, { id: 'inner', type: 'frame', parentId: 'outer' }];
    const rectangles = { outer: { x: 100, y: 100, width: 1000, height: 800 }, inner: { x: 300, y: 200, width: 600, height: 400 } };
    assert.deepEqual(draftPlacement({ x: 427, y: 318 }, frames, id => rectangles[id]), {
        parentId: 'inner', position: { x: 120, y: 120 },
    });
    assert.deepEqual(draftPlacement({ x: 301, y: 201 }, frames, id => rectangles[id]).position, { x: 20, y: 60 });
    assert.deepEqual(draftPlacement({ x: -39, y: -21 }, frames, id => rectangles[id]), {
        parentId: undefined, position: { x: -40, y: -20 },
    });
});
