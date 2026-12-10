import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const compile = async name => ts.transpileModule(await readFile(new URL(name, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText;

const { diffText } = await import(moduleURL(await compile('./agent-text-diff.ts')));

test('diffText compares literal visible text at word/CJK boundaries without interpreting markup or JSON', () => {
  const before = 'Hello old world 测试旧文本';
  const live = 'Hello new world 测试新文本';
  const { removed, added } = diffText(before, live);
  assert.deepEqual(removed.map(([s, e]) => before.slice(s, e)), ['old', '旧']);
  assert.deepEqual(added.map(([s, e]) => live.slice(s, e)), ['new', '新']);
  const literal = '**bold** "quoted" &amp; <tag> null';
  assert.deepEqual(diffText(literal, literal), { removed: [], added: [] });
});
