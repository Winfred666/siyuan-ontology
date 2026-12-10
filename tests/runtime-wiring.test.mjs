import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { copyRuntime } from '../scripts/build_runtime.mjs';

test('runtime package includes its launcher, CLI and execution, without test modules', () => {
  const root = mkdtempSync(join(tmpdir(), 'ontology-runtime-'));
  const files = {
    'scripts/runtime/pyproject.toml': '[project]',
    'scripts/runtime/uv.lock': 'version = 1',
    'scripts/runtime/.python-version': '3.12',
    'scripts/runtime/local.py': 'def connection(): pass',
    'src/exec_provider/command_runtime.py': 'app = None',
    'src/cli/__main__.py': 'print("CLI")',
    'src/cli/mcp.py': 'stdio = True',
    'src/cli/test_internal.py': 'private = True',
  };
  const write = (file, content) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  try {
    for (const [file, content] of Object.entries(files)) write(file, content);
    copyRuntime(root);
    assert.equal(readFileSync(join(root, 'dist/runtime/cli/__main__.py'), 'utf8'), 'print("CLI")');
    assert.ok(existsSync(join(root, 'dist/runtime/cli/mcp.py')));
    assert.ok(existsSync(join(root, 'dist/runtime/local.py')));
    assert.ok(!existsSync(join(root, 'dist/runtime/cli/test_internal.py')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
