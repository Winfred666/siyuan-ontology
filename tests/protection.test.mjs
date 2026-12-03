import assert from 'node:assert/strict';
import test from 'node:test';
import { ESLint } from 'eslint';

const eslint = new ESLint();
const lint = async code => (await eslint.lintText(code, { filePath: 'src/front/fgeneral/flow.ts' }))[0].messages;

test('OKF protections reject comments, suppression, unsafe types and native glue', async () => {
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

test('semantic consumers cannot import the nested SiYuan adapters', async () => {
  const messages = await lint("import { CaptureService } from '../../back_adapter/siyuan/capture-service'; void CaptureService;");
  assert.ok(messages.some(message => message.ruleId === 'no-restricted-imports'));
});
