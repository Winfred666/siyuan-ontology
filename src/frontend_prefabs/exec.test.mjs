import assert from 'node:assert/strict';
import test from 'node:test';
import { frontendModule, mockExec } from './test-modules.mjs';

const { default: Exec, ExecParams, runExec, onAction } = await import(frontendModule('./Exec.ts'));
const { readFleet } = await import(frontendModule('./FleetStats.tsx'));
const params = { runtime: 'mac', cwd: '/work', argv: ['echo', 'test'], stdin: 'input', stream: false };

test('Exec exports upstream params and its OpenUI binding delegates the same payload and result to runExec', async t => {
    const calls = mockExec(t, { stdout: 'out', stderr: 'err', exit_code: 7 });
    assert.equal(Exec.params, ExecParams);
    assert.deepEqual(await runExec(params), { stdout: 'out', stderr: 'err', exit_code: 7 });
    assert.equal(await onAction({ type: 'Exec', params }), 'outerrExit: 7');
    assert.deepEqual(calls, [params, params]);
    assert.equal(await onAction({ type: 'Other' }), undefined);
    assert.equal(calls.length, 2);
    await assert.rejects(runExec({ argv: [] }));
});

test('fetch forwards standard shared fields only, including explicit empty local runtime', async t => {
    const calls = mockExec(t);
    await runExec({ runtime: '', argv: ['pwd'], ignored: true });
    assert.deepEqual(calls, [{ runtime: '', argv: ['pwd'] }]);
});

test('configuration, HTTP and network failures stay visible to the caller', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
    await assert.rejects(runExec(params), /configuration.*HTTP 503/);
    t.mock.method(globalThis, 'fetch', async () => Response.json({ endpoint: '' }));
    await assert.rejects(runExec(params), /not configured/);
    t.mock.method(globalThis, 'fetch', async () => Response.json({ endpoint: 'http://localhost/proxy' }));
    await assert.rejects(runExec(params), /HTTP \/exec endpoint/);
    t.mock.method(globalThis, 'fetch', async url => url.endsWith('/command/config')
        ? Response.json({ endpoint: 'http://localhost/exec' }) : Response.json({ error: 'unknown runtime' }, { status: 501 }));
    await assert.rejects(runExec(params), /unknown runtime/);
    t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline'); });
    await assert.rejects(runExec(params), /offline/);
});

function streamFetch(t, events, terminal = true) {
    const bytes = new TextEncoder().encode(events.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''));
    let cancelled = 0;
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        if (url.endsWith('/command/config')) return Response.json({ endpoint: 'http://localhost/exec' });
        assert.equal(options.headers.Accept, 'text/event-stream');
        assert.equal(JSON.parse(options.body).stream, true);
        return new Response(new ReadableStream({
            start(controller) {
                for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
                if (!terminal) controller.close();
            },
            cancel() { cancelled++; },
        }));
    });
    return () => cancelled;
}

test('streaming preserves UTF-8, split SSE frames and runner/OpenUI parity, and releases readers', async t => {
    const events = [{ type: 'stdout', text: 'héllo\n' }, { type: 'stderr', text: 'warning\n' }, { type: 'exit', exit_code: 3 }];
    const cancelled = streamFetch(t, events);
    assert.deepEqual(await Array.fromAsync(await runExec({ ...params, stream: true })), events);
    assert.equal(await onAction({ type: 'Exec', params: { ...params, stream: true } }), 'héllo\nwarning\nExit: 3');
    assert.equal(cancelled(), 2);
});

test('stream errors, early termination and caller cancellation are not reported as command success', async t => {
    let cancelled = streamFetch(t, [{ type: 'error', error: 'disconnected' }]);
    assert.equal(await onAction({ type: 'Exec', params: { ...params, stream: true } }), 'disconnected');
    assert.equal(cancelled(), 1);
    streamFetch(t, [{ type: 'stdout', text: 'partial' }], false);
    await assert.rejects(Array.fromAsync(await runExec({ ...params, stream: true })), /before a result/);
    cancelled = streamFetch(t, [{ type: 'stdout', text: 'partial' }]);
    for await (const event of await runExec({ ...params, stream: true })) { assert.equal(event.text, 'partial'); break; }
    assert.equal(cancelled(), 1);
    const controller = new AbortController();
    controller.abort();
    t.mock.method(globalThis, 'fetch', async (_, options) => options.signal.throwIfAborted());
    await assert.rejects(runExec(params, controller.signal), { name: 'AbortError' });
});

test('FleetStats sends its visible argv over POST /exec and parses the buffered response', async t => {
    const calls = mockExec(t, { stdout: '[]', stderr: '', exit_code: 0 });
    assert.equal((await readFleet({ runtime: 'mac', machine: 'mac' }, new AbortController().signal)).status, 'Waiting for the collector');
    assert.deepEqual(calls, [{ runtime: 'mac', argv: ['fleet-stats', 'status', 'mac', '-n', '24'] }]);
    mockExec(t, { stdout: '', stderr: 'collector missing', exit_code: 1 });
    await assert.rejects(readFleet({ machine: 'mac' }, new AbortController().signal), /collector missing/);
});
