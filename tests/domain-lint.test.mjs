import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { lintDomain } from '../scripts/lint-domain.mjs';

test('word ban covers domain strings, identifiers, comments and styles, but permits native implementations', () => {
  const root = mkdtempSync(join(tmpdir(), 'canvas-domain-lint-'));
  const files = {
    'src/frontend_core/fcomponent/card.tsx': 'export const openSiYuan = 1;',
    'src/frontend_core/design_token/style.scss': '/* SIYUAN theme */',
    'src/backend_core/capture.ts': 'export const url = "siyuan://blocks/example";',
    'src/exec_provider/commands.py': '# SiYuAn',
    'src/frontend/siyuan/index.ts': 'import { Plugin } from "siyuan";',
  };
  const command = resolve('scripts/lint-domain.mjs');
  try {
    for (const [file, source] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), source);
    }
    assert.equal(lintDomain(root).length, 4);
    assert.equal(spawnSync(process.execPath, [command], { cwd: root }).status, 1);
    for (const file of Object.keys(files).filter(file => !file.startsWith('src/frontend/'))) {
      writeFileSync(join(root, file), '/* platform-neutral */');
    }
    assert.deepEqual(lintDomain(root), []);
    assert.equal(spawnSync(process.execPath, [command], { cwd: root }).status, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
