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
      'runtime/local.py', 'runtime/cli/__main__.py', 'runtime/cli/mcp.py', 'runtime/exec_provider/command_runtime.py', 'runtime/pyproject.toml', 'runtime/uv.lock', 'runtime/.python-version',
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
