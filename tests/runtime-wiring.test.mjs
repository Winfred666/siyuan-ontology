import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { copyRuntime } from '../scripts/build_runtime.mjs';

test('runtime build includes CLI Python modules only when the source is present', () => {
  const root = mkdtempSync(join(tmpdir(), 'ontology-runtime-'));
  const files = {
    'scripts/runtime/pyproject.toml': '[project]',
    'scripts/runtime/uv.lock': 'version = 1',
    'scripts/runtime/.python-version': '3.12',
    'src/exec_provider/command_runtime.py': 'app = None',
  };
  const write = (file, content) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  try {
    for (const [file, content] of Object.entries(files)) write(file, content);
    copyRuntime(root);
    assert.ok(!existsSync(join(root, 'dist/runtime/cli')));
    write('src/cli/__main__.py', 'print("CLI")');
    write('src/cli/mcp_server.py', 'stdio = True');
    copyRuntime(root);
    assert.equal(readFileSync(join(root, 'dist/runtime/cli/__main__.py'), 'utf8'), 'print("CLI")');
    assert.ok(existsSync(join(root, 'dist/runtime/cli/mcp_server.py')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
