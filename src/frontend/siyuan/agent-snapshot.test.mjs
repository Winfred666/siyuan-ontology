import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const source = ts.transpileModule(await readFile(new URL('./agent-snapshot.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText;
const { deletedLabel } = await import(moduleURL(source));

test('deletion labels abbreviate long and empty baselines', () => {
  assert.equal(deletedLabel('测试'.repeat(100)), '“' + '测试'.repeat(8) + '…” is deleted');
  assert.equal(deletedLabel('\u200b'), 'Empty block is deleted');
});
