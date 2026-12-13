import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { lintDomain } from '../scripts/lint-domain.mjs';
import { lintPrefabSource } from '../src/backend/siyuan/prefab-validation.ts';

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

test('prefab domain lint allows fetch and keeps flat source and native import boundaries', () => {
  const root = mkdtempSync(join(tmpdir(), 'canvas-prefab-lint-'));
  const file = join(root, 'src/frontend_prefabs/Network.ts');
  const allowed = `
import './card.css'; import { helper } from './helper';
import { z } from 'zod/v4';
import type { HostCapabilities } from '../contracts/host-capabilities';
import { useRuntimeHost } from '../frontend_core/fcomponent/runtime-host';
import { ArrowLeft } from 'lucide-react'; import CodeMirror from '@uiw/react-codemirror';
void fetch('/api/read'); void window.fetch('/api/read'); void globalThis['fetch']('/api/read');
`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, allowed);
    assert.deepEqual(lintDomain(root), []);
    for (const name of ['siyuan', '../frontend/siyuan/desktop', '../backend/siyuan/backend',
      '../backend_core/graph', '../exec_provider/commands', 'node:child_process', '@codemirror/view', 'react-arborist']) {
      for (const code of [`import * as forbidden from '${name}';`, `export * from '${name}';`,
        `void import('${name}');`, `require('${name}');`, `import native = require('${name}');`]) {
        writeFileSync(file, code);
        assert.ok(lintDomain(root).some(error => error.includes('Forbidden prefab import')), code);
      }
    }
    writeFileSync(file, "import remote from 'https://esm.sh/zod';");
    assert.ok(lintDomain(root).some(error => error.includes('Forbidden prefab import')));
    for (const access of ['window.siyuan', "window['siyuan']"]) {
      writeFileSync(file, `void ${access};`);
      assert.ok(lintDomain(root).some(error => error.includes('Native globals')), access);
    }
    writeFileSync(file, allowed);
    assert.deepEqual(lintPrefabSource('explorer-tree.tsx', "import { Tree } from 'react-arborist';"), []);
    const nested = join(root, 'src/frontend_prefabs/nested/Network.ts');
    mkdirSync(dirname(nested)); writeFileSync(nested, 'export const value = 1;');
    assert.ok(lintDomain(root).some(error => error.includes('must be flat')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('TSX URI comments match the exported component name case-insensitively; actions and helpers are exempt', () => {
  const root = mkdtempSync(join(tmpdir(), 'canvas-prefab-uri-'));
  const file = join(root, 'src/frontend_prefabs/Panel.tsx');
  const component = 'export default defineComponent({ name: "Caption" });';
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(join(dirname(file), 'helper.ts'), 'export const value = 1;');
    writeFileSync(join(dirname(file), 'Exec.ts'), 'export default {};');
    writeFileSync(file, component);
    const missing = lintPrefabSource('Panel.tsx', component);
    assert.match(missing.join('\n'), /Require one openui:\/\/Caption usage comment/);
    assert.deepEqual(lintDomain(root), missing);
    writeFileSync(file, 'export const href = "openui://Caption?text=https%3A%2F%2Fexample.com";' + component);
    assert.equal(lintDomain(root).length, 1);
    const example = '/* openui://Caption?text=https%3A%2F%2Fexample.com%2F%3Fq%3Da%2Bb%26part%3D2%23section */\n';
    writeFileSync(file, example + component);
    assert.deepEqual(lintDomain(root), []);
    writeFileSync(file, example.replace('Caption', 'caption') + component);
    assert.deepEqual(lintDomain(root), []);
    writeFileSync(file, example + component.replace('export default ', 'const View = ') + 'export default View;');
    assert.deepEqual(lintDomain(root), []);
    writeFileSync(file, example.replace('Caption', 'Panel') + component);
    assert.equal(lintDomain(root).length, 1);
    writeFileSync(file, example + example + component);
    assert.equal(lintDomain(root).length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
