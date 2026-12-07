import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import ts from 'typescript';

const run = promisify(execFile);
const moduleURL = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
async function load(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  let { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } });
  for (const name of ['git-cms-model', 'runtime-files']) {
    if (outputText.includes(`"../${name}"`)) outputText = outputText.replace(`"../${name}"`, JSON.stringify(await load(`../${name}.ts`)));
  }
  return moduleURL(outputText);
}
const { createWorkspace } = await import(await load('./workspace.ts'));
const { loadHistory } = await import(await load('./load-history.ts'));
const { writeFile: saveFile } = await import(await load('../runtime-files.ts'));

test('original Git staging, contents, counts and history use the injected command port', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'okf-scm-port-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const calls = [];
  const host = { async exec(action) {
    calls.push(action);
    assert.equal(action.runtime, 'mac');
    assert.ok(action.cwd === cwd || action.cwd === join(cwd, 'nested'));
    const { stdout, stderr } = await run(action.argv[0], action.argv.slice(1), { cwd: action.cwd });
    return { stdout, stderr, exit_code: 0 };
  } };
  const w = createWorkspace(host);
  const git = args => w.git('mac', cwd, args);
  await git(['init', '-b', 'main']);
  await git(['config', 'user.name', 'Port test']);
  await git(['config', 'user.email', 'port@example.invalid']);
  await mkdir(join(cwd, 'nested'));
  await writeFile(join(cwd, 'nested/a file.txt'), 'original\n');
  await w.stage('mac', cwd, 'nested/a file.txt');
  await w.commit('mac', cwd, 'Original commit');
  await writeFile(join(cwd, 'nested/a file.txt'), 'modified\nsecond\n');
  const status = w.parseStatus(await git(['status', '--porcelain=v1', '-z', '--branch', '--no-renames']));
  assert.equal(status.branch, 'main');
  assert.deepEqual(status.files, [{ path: 'nested/a file.txt', index: ' ', worktree: 'M' }]);
  const file = { path: 'nested/a file.txt', status: 'M', staged: false };
  assert.match(await w.fileDiff('mac', cwd, file), /\+modified/);
  assert.deepEqual(await w.fileDiffContents('mac', cwd, file), { original: 'original\n', modified: 'modified\nsecond\n' });
  await w.stage('mac', cwd, file.path);
  assert.deepEqual(await w.fileDiffContents('mac', cwd, { ...file, staged: true }), { original: 'original\n', modified: 'modified\nsecond\n' });
  assert.deepEqual(w.parseNumstat(await git(['diff', '--cached', '--numstat', '-z'])), { [file.path]: { added: '2', deleted: '1' } });
  await w.unstage('mac', cwd, file.path);
  assert.equal(await git(['diff', '--cached', '--name-only']), '');
  assert.equal(await w.worktreeRoot('mac', join(cwd, 'nested')), await realpath(cwd));
  const history = await loadHistory(w.git, 'mac', cwd, new AbortController().signal);
  assert.equal(history[0].message, 'Original commit');
  assert.deepEqual((await w.commitFiles('mac', cwd, history[0].hash)).map(f => [f.path, f.added]), [[file.path, '1']]);
  assert.ok(calls.filter(c => c.argv[0] === 'git').every(c => c.argv[1] === '--literal-pathspecs'));
});

test('file saves keep the original atomic write and disk-conflict behavior through host.exec stdin', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'okf-editor-port-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, 'draft.txt'), 'first');
  const host = { exec: action => new Promise((resolve, reject) => {
    const process = execFile(action.argv[0], action.argv.slice(1), { cwd: action.cwd }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') reject(error);
      else resolve({ stdout, stderr, exit_code: error?.code ?? 0 });
    });
    process.stdin.end(action.stdin);
  }) };
  await saveFile(host, 'mac', cwd, 'draft.txt', 'saved', 'first');
  assert.equal(await readFile(join(cwd, 'draft.txt'), 'utf8'), 'saved');
  await assert.rejects(saveFile(host, 'mac', cwd, 'draft.txt', 'stale overwrite', 'first'), /File changed on disk/);
  assert.equal(await readFile(join(cwd, 'draft.txt'), 'utf8'), 'saved');
});
