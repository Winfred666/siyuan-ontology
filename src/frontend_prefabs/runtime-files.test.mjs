import assert from 'node:assert/strict';
import test from 'node:test';
import { frontendModule, mockExec } from './test-modules.mjs';
const { checkEntryName, createEntry, listFiles, readFile, renameEntry } = await import(frontendModule('./runtime-files.ts'));

test('the explorer constructs ordinary argv and sends only the standard shared action payload', async t => {
    const entries = [{ name: 'a; $(not-a-command).txt', directory: false }, { name: 'folder', directory: true }];
    const calls = mockExec(t, { stdout: JSON.stringify(entries), stderr: '', exit_code: 0 });
    assert.deepEqual(await listFiles('configured-machine', '/working folder', './folder with spaces'), entries);
    assert.equal(calls.length, 1);
    const [action] = calls;
    assert.deepEqual(Object.keys(action).sort(), ['argv', 'cwd', 'runtime']);
    assert.equal(action.runtime, 'configured-machine');
    assert.equal(action.cwd, '/working folder');
    assert.equal(action.argv[0], 'python3');
    assert.equal(action.argv[1], '-c');
    assert.equal(action.argv.at(-1), './folder with spaces');
});

test('create and rename use literal argv, and preserve empty runtime for local execution', async t => {
    const calls = mockExec(t);
    await createEntry('', '/work', 'folder/new file.txt', false);
    await createEntry('', '/work', 'new folder', true);
    await renameEntry('', '/work', 'old; name', 'new; name');
    assert.deepEqual(calls.map(action => action.argv.slice(3)), [
        ['file', 'folder/new file.txt'], ['folder', 'new folder'], ['old; name', 'new; name'],
    ]);
    assert.ok(calls.every(action => action.runtime === '' && action.cwd === '/work' && action.argv[0] === 'python3'));
    assert.ok(calls.every(action => Object.keys(action).sort().join(',') === 'argv,cwd,runtime'));
});

test('invalid names, listings and failed shared commands are visible errors', async t => {
    for (const name of ['', '  ', '.', '..', '../escape', 'a/b', 'a\\b', 'a\0b']) assert.throws(() => checkEntryName(name));
    assert.equal(checkEntryName(' name with spaces.txt '), ' name with spaces.txt ');
    for (const raw of ['not json', '{}', '[{"name":"missing type"}]', '[null]']) {
        mockExec(t, { stdout: raw, stderr: '', exit_code: 0 });
        await assert.rejects(listFiles('', '/work', '.'));
    }
    mockExec(t, { stdout: '', stderr: 'Runtime not configured', exit_code: 1 });
    await assert.rejects(listFiles('', '/work', '.'), /Runtime not configured/);
    mockExec(t, { stdout: '', stderr: '', exit_code: 2 });
    await assert.rejects(createEntry('', '/work', 'a', false), /code 2/);
});

test('file opening uses the original UTF-8 read command without a filesystem action field', async t => {
    const text = 'line one\n文字\n';
    const calls = mockExec(t, { stdout: text, stderr: '', exit_code: 0 });
    assert.equal(await readFile('configured-machine', '/work', 'folder/read me.txt'), text);
    assert.deepEqual(Object.keys(calls[0]).sort(), ['argv', 'cwd', 'runtime']);
    assert.equal(calls[0].argv[0], 'python3');
    assert.equal(calls[0].argv.at(-1), 'folder/read me.txt');
});
