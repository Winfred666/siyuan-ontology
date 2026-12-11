import assert from 'node:assert/strict';
import test from 'node:test';
import { ESLint } from 'eslint';

const eslint = new ESLint();
const lint = async (code, filePath = 'src/frontend_core/fgeneral/flow.ts') => (await eslint.lintText(code, { filePath }))[0].messages;

test('Ontology Canvas protections reject comments, suppression, unsafe types and native glue', async () => {
  const messages = await lint(`// explanation
// @ts-ignore
export const value: any = fetch('/capture');
import { Plugin } from 'siyuan';
void Plugin;
`);
  const rules = new Set(messages.map(message => message.ruleId));
  for (const rule of ['local/line-comments', '@typescript-eslint/ban-ts-comment', '@typescript-eslint/no-explicit-any', 'no-restricted-imports', 'no-restricted-globals']) {
    assert.ok(rules.has(rule), rule);
  }
});

test('file limit cannot be disabled inline; TODO follow-ups remain allowed', async () => {
  const messages = await lint(`/* eslint-disable */\n${Array.from({ length: 301 }, (_, i) => `export const n${i} = ${i};`).join('\n')}`);
  assert.ok(messages.some(message => message.ruleId === 'local/max-lines'));
  assert.ok(messages.some(message => message.message.includes('noInlineConfig')));
  assert.deepEqual(await lint('// TODO: implement the next requested feature\nexport const n = 1;'), []);
});

test('helpers cannot import native host implementations', async () => {
  const messages = await lint("import { CaptureService } from '../../backend/siyuan/capture-service'; void CaptureService;");
  assert.ok(messages.some(message => message.ruleId === 'no-restricted-imports'));
});

const lintContract = code => lint(code, 'src/contracts/vault-graph.ts');

test('contracts reject all comments and inline disables, but allow type-only declarations and imports', async () => {
  assert.deepEqual(await lintContract('import type { HostCapabilities } from "./host-capabilities";\nexport type Host = HostCapabilities;\nexport interface Request { id: string; }'), []);
  for (const comment of ['// TODO: follow up', '/* block */', '/** JSDoc */', '/* eslint-disable */', '// eslint-disable-next-line']) {
    assert.ok((await lintContract(`${comment}\nexport type ID = string;`)).some(message => message.ruleId === 'local/no-comments'), comment);
  }
});

test('contracts reject runtime declarations and wrappers, and enforce 60 nonblank lines', async () => {
  for (const code of [
    'export const value = 1;', 'const hidden = 1;', 'export enum Mode { On }', 'export namespace Scope {}',
    'export class Service {}', 'export function run() {}', 'export default 1;', 'declare const value: string;',
    'import { HostCapabilities } from "./host-capabilities";', 'export type { HostCapabilities } from "./host-capabilities";',
    'interface Hidden { id: string; }',
  ]) {
    assert.ok((await lintContract(code)).some(message => message.ruleId === 'no-restricted-syntax'), code);
  }
  const lines = count => Array.from({ length: count }, (_, i) => `export type T${i} = string;`).join('\n\n');
  assert.deepEqual(await lintContract(lines(60)), []);
  assert.ok((await lintContract(lines(61))).some(message => message.ruleId === 'max-lines'));
});

const lintPrefab = code => lint(code, 'src/frontend_prefabs/Exec.ts');

test('prefabs allow direct HTTP fetch but keep native/backend/execution import bans', async () => {
  assert.deepEqual(await lintPrefab(`
void fetch('/api/read');
void window.fetch('/api/read');
void globalThis.fetch('/api/read');
void window['fetch']('/api/read');
void globalThis['fetch']('/api/read');
import { z } from 'zod/v4'; void z;
import { useRuntimeHost } from '../frontend_core/fcomponent/runtime-host'; void useRuntimeHost;
import type { HostCapabilities } from '../contracts/host-capabilities';
export type Host = HostCapabilities;
`), []);
  for (const name of ['siyuan', 'siyuan/api', '../frontend/siyuan/desktop', '../backend/siyuan/backend',
    '../backend_core/graph', '../exec_provider/commands', 'node:child_process']) {
    assert.ok((await lintPrefab(`import * as forbidden from '${name}'; void forbidden;`))
      .some(message => message.ruleId === 'no-restricted-imports'), name);
  }
  assert.ok((await lintPrefab('void window.siyuan;')).some(message => message.ruleId === 'no-restricted-properties'));
});
