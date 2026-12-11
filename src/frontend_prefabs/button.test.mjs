import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const stubURL = moduleURL(`
export { action, BuiltinActionType, defineComponent } from ${JSON.stringify(import.meta.resolve('@openuidev/react-lang'))};
export const calls = [], environment = { interactive: true }, OpenUIEnvironment = {};
export const useContext = () => environment;
export const useTriggerAction = () => (...args) => calls.push(args);
`);
const stubs = await import(stubURL);
const source = await readFile(new URL('./Button.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const { default: Button } = await import(moduleURL(code.replace(/from "([^"]+)"/g, (_, name) =>
  `from ${JSON.stringify(['zod/v4', 'react/jsx-runtime'].includes(name) ? import.meta.resolve(name) : stubURL)}`)));

test('named custom action bindings use the native plan; native DSL plans and built-ins remain unchanged', () => {
  const params = { argv: ['pwd'], runtime: '', cwd: '/tmp' };
  const plan = { steps: [{ type: 'custom_action', name: 'Exec', params }] };
  for (const [onClick, expected] of [
    [{ type: 'Exec', params }, plan],
    [plan, plan],
    [{ type: 'open_url', url: 'https://example.com/?x=1&y=2#part' }, null],
    [{ type: 'continue_conversation', context: 'literal' }, null],
  ]) {
    const button = Button.component({ props: { label: 'Run', onClick } });
    assert.equal(button.props.disabled, false);
    button.props.onClick();
    assert.deepEqual(stubs.calls.at(-1), ['', undefined, expected ?? onClick]);
  }
  stubs.environment.interactive = false;
  assert.equal(Button.component({ props: { label: 'Run', onClick: plan } }).props.disabled, true);
});
