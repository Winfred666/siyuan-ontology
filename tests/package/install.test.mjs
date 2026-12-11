import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';

test('installed package serves /exec and streaming with shared dependencies and no source imports', async () => {
  const archive = resolve('package.zip');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ontology-package-')));
  const install = join(root, 'data/plugins/ontology');
  let child;
  try {
    mkdirSync(install, { recursive: true });
    execFileSync('unzip', ['-q', archive, '-d', install]);
    const manifest = JSON.parse(readFileSync(join(install, 'plugin.json'), 'utf8'));
    assert.equal(manifest.name, 'ontology');
    for (const file of ['index.js', 'index.css', 'kernel.js', 'README.md', 'README.zh-CN.md',
      'runtime/local.py', 'runtime/service.py', 'runtime/install.command', 'runtime/install.ps1', 'runtime/cli/__main__.py', 'runtime/cli/mcp.py', 'runtime/exec_provider/command_runtime.py', 'runtime/pyproject.toml', 'runtime/uv.lock', 'runtime/.python-version',
      'skills/siyuan-ontology/SKILL.md',
      ...Object.values(manifest.readme), manifest.icon, manifest.preview]) {
      assert.ok(existsSync(join(install, file)), `Missing ${file}`);
    }
    for (const file of ['src', 'node_modules', 'package.json', 'runtime/.venv', 'runtime/exec_provider/__pycache__']) {
      assert.ok(!existsSync(join(install, file)), `Unexpected ${file}`);
    }
    const sources = readdirSync('src/frontend_prefabs').filter(name => /\.(tsx?|css)$/.test(name)).sort();
    assert.deepEqual(readdirSync(join(install, 'prefabs/source')).sort(), sources);
    for (const source of sources) {
      assert.deepEqual(readFileSync(join(install, 'prefabs/source', source)), readFileSync(join('src/frontend_prefabs', source)), source);
    }
    const runtime = join(install, 'runtime');
    const project = resolve('scripts/runtime');
    const env = { ...process.env, ONTOLOGY_RUNTIME_ROUTES: '{"mac":"local"}',
      UV_PROJECT_ENVIRONMENT: join(project, '.venv') };
    delete env.PYTHONPATH;
    delete env.VIRTUAL_ENV;
    child = spawn('uv', ['run', '--project', project, '--frozen', '--no-dev', 'python', '-B', '-m',
      'uvicorn', '--app-dir', runtime, 'exec_provider.command_runtime:app', '--host', '127.0.0.1', '--port', '0'], {
      cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let failure;
    child.on('error', error => { failure = error; });
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    let endpoint;
    for (let attempt = 0; attempt < 600; attempt++) {
      if (failure) throw failure;
      if (child.exitCode !== null) throw new Error(`Packaged runtime exited: ${output}`);
      const match = /Uvicorn running on (http:\/\/127\.0\.0\.1:\d+)/.exec(output);
      if (match) { endpoint = `${match[1]}/exec`; break; }
      await setTimeout(100);
    }
    assert.ok(endpoint, `Packaged runtime failed to start: ${output}`);
    const request = { runtime: 'mac', cwd: install, argv: ['python', '-c', 'import os; print(os.getcwd())'] };
    const options = { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request), signal: AbortSignal.timeout(15000) };
    const response = await fetch(endpoint, options);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { exit_code: 0, stdout: `${install}\n`, stderr: '' });
    const stream = await fetch(endpoint, { ...options, body: JSON.stringify({ ...request, stream: true }),
      signal: AbortSignal.timeout(15000) });
    assert.equal(stream.status, 200);
    const events = (await stream.text()).split('\n').filter(line => line.startsWith('data:'))
      .map(line => JSON.parse(line.slice(5)));
    assert.ok(events.some(event => event.type === 'exit' && event.exit_code === 0));
    const input = 'unicode 🙂\n' + 'x'.repeat(180000);
    const roundtrip = { argv: ['python', '-c', 'import sys; sys.stdout.buffer.write(sys.stdin.buffer.read()); sys.stderr.buffer.write("error:🙂".encode()); sys.exit(7)'], stdin: input };
    const json = await fetch(endpoint, { ...options, body: JSON.stringify(roundtrip), signal: AbortSignal.timeout(15000) });
    assert.deepEqual(await json.json(), { exit_code: 7, stdout: input, stderr: 'error:🙂' });
    const streamed = await fetch(endpoint, { ...options, body: JSON.stringify({ ...roundtrip, stream: true }), signal: AbortSignal.timeout(15000) });
    const frames = (await streamed.text()).split('\n').filter(line => line.startsWith('data:')).map(line => JSON.parse(line.slice(5)));
    assert.equal(frames.filter(frame => frame.type === 'stdout').map(frame => frame.text).join(''), input);
    assert.equal(frames.filter(frame => frame.type === 'stderr').map(frame => frame.text).join(''), 'error:🙂');
    assert.ok(frames.some(frame => frame.type === 'exit' && frame.exit_code === 7));
    const oversized = { argv: ['python', '-c', 'import sys; sys.stdout.write("x" * (2*1024*1024+1))'] };
    const overflow = await fetch(endpoint, { ...options, body: JSON.stringify(oversized), signal: AbortSignal.timeout(15000) });
    assert.equal(overflow.status, 400);
    const overflowStream = await fetch(endpoint, { ...options, body: JSON.stringify({ ...oversized, stream: true }), signal: AbortSignal.timeout(15000) });
    assert.match(await overflowStream.text(), /command output exceeds 2 MiB/);
    const pidFile = join(root, 'descendant.pid');
    const script = 'import subprocess,sys; subprocess.Popen([sys.executable,"-c",' + JSON.stringify('import os,time; open(' + JSON.stringify(pidFile) + ',"w").write(str(os.getpid())); time.sleep(60)') + ']); print("leader exited",flush=True)';
    const controller = new AbortController();
    const orphanStream = await fetch(endpoint, { ...options, body: JSON.stringify({ argv: ['python', '-c', script], stream: true }), signal: controller.signal });
    const reader = orphanStream.body.getReader();
    await reader.read();
    for (let i = 0; i < 100 && !existsSync(pidFile); i++) await setTimeout(50);
    assert.ok(existsSync(pidFile));
    const descendant = Number(readFileSync(pidFile, 'utf8'));
    controller.abort();
    await reader.cancel().catch(() => {});
    let alive = true;
    for (let i = 0; i < 100; i++) {
      try { process.kill(descendant, 0); } catch (error) { if (error.code === 'ESRCH') { alive = false; break; } else throw error; }
      await setTimeout(50);
    }
    assert.equal(alive, false, 'Disconnect must kill descendants even after the leader exits');
    execFileSync('uv', ['run', '--project', project, '--frozen', '--no-dev', 'python', '-B', '-c', String.raw`
import ctypes, io, os, signal, subprocess, sys, time
from unittest.mock import MagicMock, patch
sys.path.insert(0, sys.argv[1])
from exec_provider import commands
from exec_provider.command_stream import CommandResponse
with patch.object(commands, 'COMMAND_TIMEOUT', .1):
    try:
        commands.execute({'argv': [sys.executable, '-c', 'import time; time.sleep(30)']})
        raise AssertionError('Expected the existing JSON deadline')
    except subprocess.TimeoutExpired:
        pass
response = CommandResponse({'argv': [sys.executable, '-c', 'import time; time.sleep(30)']})
assert response.events.maxsize == 8
response.close()  # Also covers cancellation before the first SSE frame.
assert response.process.poll() is not None
kernel = MagicMock()
kernel.CreateJobObjectW.return_value = 123
process = MagicMock()
process._handle = 456
process.stdin = io.BytesIO()
with patch.object(ctypes, 'WinDLL', return_value=kernel, create=True), patch.object(commands.os, 'name', 'nt'), patch.object(commands.subprocess, 'Popen', return_value=process) as popen:
    result = commands.spawn(['tool.exe', 'argument with spaces'], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert process.stdin.getvalue() == b'\0'
    assert kernel.SetInformationJobObject.call_args.args[2]._obj.Basic.LimitFlags == 0x2000
    assert kernel.AssignProcessToJobObject.call_args.args == (123, 456)
    assert 'os.read(0,1)' in popen.call_args.args[0][2]
    assert popen.call_args.args[0][-2:] == ['tool.exe', 'argument with spaces']
    commands.stop(result)
    commands.stop(result)
    kernel.CloseHandle.assert_called_once_with(123)
print('Real packaged timeout/early cancellation and mocked Windows native-job gate/closure passed; not native Windows proof.')
`, runtime], { env, stdio: 'pipe', timeout: 30000 });
    assert.ok(!existsSync(join(install, 'catalog.json')));
    assert.ok(!existsSync(join(runtime, '.venv')), 'Packaged checks must reuse the worktree environment');
  } finally {
    if (child?.pid && child.exitCode === null) {
      const exited = once(child, 'exit');
      process.kill(-child.pid, 'SIGTERM');
      await exited;
    }
    rmSync(root, { recursive: true, force: true });
  }
});
