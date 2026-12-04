import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = (await readFile(new URL('./file-explorer-model.ts', import.meta.url), 'utf8'))
    .replace('"./prefab-target"', JSON.stringify(new URL('./prefab-target.ts', import.meta.url).href));
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
const { readFileExplorerLocation } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

const document = value => ({ readDocument: async () => `\`\`\`json\n${JSON.stringify(value)}\n\`\`\`` });

test('the original OKF runtime/cwd/path shape retains optional file and source-line selection', async () => {
    const target = { runtime: 'configured-machine', cwd: '/work', path: 'src', selectedFile: 'src/main.ts', lines: [2, 5] };
    assert.deepEqual(await readFileExplorerLocation(document(target), 'owned-document'), target);
    assert.deepEqual(await readFileExplorerLocation(document({ runtime: '', cwd: '/work' }), 'owned-document'),
        { runtime: '', cwd: '/work', path: '.', selectedFile: null, lines: null });
});

test('location reads through the shared host without writing the source document', async () => {
    let reads = 0;
    const host = { readDocument: async id => { assert.equal(id, 'owned-document'); reads++; return '```json\n{"runtime":"local","cwd":"/tmp"}\n```'; } };
    await readFileExplorerLocation(host, 'owned-document');
    assert.equal(reads, 1);
});

test('invalid original location fields are visible errors', async () => {
    for (const target of [{ cwd: '/work' }, { runtime: 'local', cwd: 5 },
        { runtime: 'local', cwd: '/work', path: null }, { runtime: 'local', cwd: '/work', selectedFile: 1 },
        ...[[], [0], [1.5], [1, 2, 3], '1'].map(lines => ({ runtime: 'local', cwd: '/work', lines }))]) {
        await assert.rejects(readFileExplorerLocation(document(target), 'owned-document'));
    }
});
