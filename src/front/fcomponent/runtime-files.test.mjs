import assert from 'node:assert/strict';
import test from 'node:test';
import { checkEntryName, createEntry, listFiles, readFile, renameEntry } from './runtime-files.ts';

function capability(stdout = '', stderr = '', exit_code = 0) {
    const calls = [];
    const host = { exec: async action => { calls.push(action); return { stdout, stderr, exit_code }; } };
    return { host, calls };
}

test('the explorer constructs ordinary argv and sends only the standard shared action payload', async () => {
    const entries = [{ name: 'a; $(not-a-command).txt', directory: false }, { name: 'folder', directory: true }];
    const { host, calls } = capability(JSON.stringify(entries));
    assert.deepEqual(await listFiles(host, 'configured-machine', '/working folder', './folder with spaces'), entries);
    assert.equal(calls.length, 1);
    const [action] = calls;
    assert.deepEqual(Object.keys(action).sort(), ['argv', 'cwd', 'runtime']);
    assert.equal(action.runtime, 'configured-machine');
    assert.equal(action.cwd, '/working folder');
    assert.equal(action.argv[0], 'python3');
    assert.equal(action.argv[1], '-c');
    assert.equal(action.argv.at(-1), './folder with spaces');
});

test('create and rename use literal argv, and preserve empty runtime for local execution', async () => {
    const { host, calls } = capability();
    await createEntry(host, '', '/work', 'folder/new file.txt', false);
    await createEntry(host, '', '/work', 'new folder', true);
    await renameEntry(host, '', '/work', 'old; name', 'new; name');
    assert.deepEqual(calls.map(action => action.argv.slice(3)), [
        ['file', 'folder/new file.txt'], ['folder', 'new folder'], ['old; name', 'new; name'],
    ]);
    assert.ok(calls.every(action => action.runtime === '' && action.cwd === '/work' && action.argv[0] === 'python3'));
    assert.ok(calls.every(action => Object.keys(action).sort().join(',') === 'argv,cwd,runtime'));
});

test('invalid names, listings and failed shared commands are visible errors', async () => {
    for (const name of ['', '  ', '.', '..', '../escape', 'a/b', 'a\\b', 'a\0b']) assert.throws(() => checkEntryName(name));
    assert.equal(checkEntryName(' name with spaces.txt '), ' name with spaces.txt ');
    for (const raw of ['not json', '{}', '[{"name":"missing type"}]', '[null]']) {
        await assert.rejects(listFiles(capability(raw).host, '', '/work', '.'));
    }
    await assert.rejects(listFiles(capability('', 'Runtime not configured', 1).host, '', '/work', '.'), /Runtime not configured/);
    await assert.rejects(createEntry(capability('', '', 2).host, '', '/work', 'a', false), /code 2/);
});

test('the buffered explorer does not reinterpret a stream as a successful command result', async () => {
    const host = { exec: async () => (async function* () { yield { type: 'exit', exit_code: 0 }; })() };
    await assert.rejects(listFiles(host, '', '/work', '.'), /Expected buffered command output/);
});


test('file opening uses the original UTF-8 read command without a filesystem action field', async () => {
    const text = 'line one\n文字\n';
    const { host, calls } = capability(text);
    assert.equal(await readFile(host, 'configured-machine', '/work', 'folder/read me.txt'), text);
    assert.deepEqual(Object.keys(calls[0]).sort(), ['argv', 'cwd', 'runtime']);
    assert.equal(calls[0].argv[0], 'python3');
    assert.equal(calls[0].argv.at(-1), 'folder/read me.txt');
});
