import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./Exec.ts', import.meta.url), 'utf8');
const nativeUrl = `data:text/javascript,${encodeURIComponent('export const notifications = []; export const showMessage = message => notifications.push(message);')}`;
const { notifications } = await import(nativeUrl);
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText
  .replaceAll('"@openuidev/react-lang"', JSON.stringify(import.meta.resolve('@openuidev/react-lang')))
  .replaceAll('"zod/v4"', JSON.stringify(import.meta.resolve('zod/v4')))
  .replaceAll('"siyuan"', JSON.stringify(nativeUrl));
const { exec } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('stored execution forwards shared fields only and keeps transport failures distinct from command failures', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  notifications.length = 0;
  const calls = [];
  let status = 200;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/command/config')) return Response.json({ endpoint: 'http://localhost/exec', runtime: 'ignored', cwd: '/ignored' });
    calls.push(JSON.parse(options.body));
    return Response.json(status === 200 ? { stdout: 'out', stderr: '', exit_code: 7 } : { error: 'unknown runtime' }, { status });
  };
  assert.equal((await exec({ argv: ['echo', 'test'], ignored: true })).exit_code, 7);
  await exec({ runtime: 'mac', cwd: '/', argv: ['pwd'], stdin: 'input', stream: false });
  assert.deepEqual(calls, [{ argv: ['echo', 'test'] }, { runtime: 'mac', cwd: '/', argv: ['pwd'], stdin: 'input', stream: false }]);
  status = 501;
  await assert.rejects(exec({ argv: ['pwd'] }), /unknown runtime/);
  assert.deepEqual(notifications, []);
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  await assert.rejects(exec({ argv: ['pwd'] }), /Execution engine is unavailable/);
  assert.deepEqual(notifications, ['Execution engine is unavailable.']);
});

test('stored streaming execution preserves UTF-8 and split SSE frames and closes its reader', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const expected = [{ type: 'stdout', text: 'héllo\n' }, { type: 'exit', exit_code: 0 }];
  const bytes = new TextEncoder().encode(expected.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''));
  let cancelled = 0;
  globalThis.fetch = async url => url.endsWith('/command/config') ? Response.json({ endpoint: 'http://localhost/exec' })
    : new Response(new ReadableStream({
      start(controller) { for (const byte of bytes) controller.enqueue(Uint8Array.of(byte)); },
      cancel() { cancelled++; },
    }));
  assert.deepEqual(await Array.fromAsync(await exec({ argv: ['tool'], stream: true })), expected);
  assert.equal(cancelled, 1);
});
