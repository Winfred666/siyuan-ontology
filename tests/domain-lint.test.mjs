import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { lintDomain } from '../scripts/lint-domain.mjs';

test('word ban covers domain strings, identifiers, comments and styles, but permits adapters', () => {
  const root = mkdtempSync(join(tmpdir(), 'canvas-domain-lint-'));
  const files = {
    'src/front/fcomponent/card.tsx': 'export const openSiYuan = 1;',
    'src/front/design_token/style.scss': '/* SIYUAN theme */',
    'src/back/capture.ts': 'export const url = "siyuan://blocks/example";',
    'src/backend/capture.ts': '// SiYuAn',
    'src/front_adapter/siyuan/index.ts': 'import { Plugin } from "siyuan";',
  };
  const command = resolve('scripts/lint-domain.mjs');
  try {
    for (const [file, source] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), source);
    }
    assert.equal(lintDomain(root).length, 4);
    assert.equal(spawnSync(process.execPath, [command], { cwd: root }).status, 1);
    for (const file of Object.keys(files).filter(file => !file.includes('_adapter/'))) {
      writeFileSync(join(root, file), '/* platform-neutral */');
    }
    assert.deepEqual(lintDomain(root), []);
    assert.equal(spawnSync(process.execPath, [command], { cwd: root }).status, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
