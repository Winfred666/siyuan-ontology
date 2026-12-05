import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./file-explorer-model.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
const { readFileExplorerLocation } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

test('the original OKF runtime/cwd/path shape retains optional file and source-line selection', () => {
    const target = { runtime: 'configured-machine', cwd: '/work', path: 'src', selectedFile: 'src/main.ts', lines: [2, 5] };
    assert.deepEqual(readFileExplorerLocation(target), target);
    assert.deepEqual(readFileExplorerLocation({ runtime: '', cwd: '/work' }),
        { runtime: '', cwd: '/work', path: '.', selectedFile: null, lines: null });
});

test('invalid original location fields are visible errors', () => {
    for (const target of [{ cwd: '/work' }, { runtime: 'local', cwd: 5 },
        { runtime: 'local', cwd: '/work', path: null }, { runtime: 'local', cwd: '/work', selectedFile: 1 },
        ...[[], [0], [1.5], [1, 2, 3], '1'].map(lines => ({ runtime: 'local', cwd: '/work', lines }))]) {
        assert.throws(() => readFileExplorerLocation(target));
    }
});
