import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createLibrary, createParser, defineComponent } from '@openuidev/react-lang';
import { z } from 'zod/v4';
import { frontendModule } from './test-modules.mjs';

const { parseOpenUiUri } = await import(frontendModule('../frontend_core/fgeneral/openui-uri.ts'));
const components = await Promise.all(['Button', 'Chart', 'FileExplorer', 'FleetStats', 'Git', 'Input', 'Text', 'WebView']
  .map(async name => (await import(frontendModule(`./${name}.tsx`))).default));
const { default: Exec, ExecParams } = await import(frontendModule('./Exec.ts'));
const parser = createParser(createLibrary({ components, actions: [Exec] }).toJSONSchema());
const uri = (name, props) => `openui://${name}?${new URLSearchParams(Object.entries(props)
  .map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))}`;
const samples = {
  Button: { label: 'Run', onClick: { type: 'Exec', params: { argv: ['pwd'], runtime: '', cwd: '/tmp', stream: false } } },
  Chart: { name: 'studio', title: 'Studio rhythm', labels: ['Focus', 'Rest'], values: [40, 60], kind: 'pie' },
  FileExplorer: { runtime: '', cwd: '/notes/a b?x=1&y=2#文件', path: '.', selectedFile: 'null', lines: [1, 2] },
  FleetStats: { machine: 'mac', runtime: 'mac' },
  Git: { checkouts: [{ runtime: '', cwd: '/tmp' }, { runtime: 'aliyun', cwd: '/repo a' }], selectedFile: 'false', lines: [3] },
  Input: { name: 'draft', label: 'Draft', value: '["literal"]' },
  Text: { text: '$literal ") true null 123' },
  WebView: { url: 'https://example.com/a?q="quoted"&part=2#section' },
};

test('every component URI and native positional call use the source schema keys and typed values', () => {
  for (const component of components) {
    const props = samples[component.name];
    const args = Object.keys(component.props.shape).map(key => JSON.stringify(props[key]));
    const result = parser.parse(`root = ${component.name}(${args.join(', ')})`);
    assert.deepEqual(result.meta.errors, []);
    const binding = parseOpenUiUri(uri(component.name, props), components);
    assert.deepEqual(binding.props, props);
    assert.deepEqual(binding.props, component.props.parse(result.root.props));
    assert.equal(parseOpenUiUri(uri(component.name.toLowerCase(), props), components).uri, binding.uri);
    assert.equal(parseOpenUiUri(uri(component.name, Object.fromEntries(Object.entries(props).reverse())), components).uri, binding.uri);
  }
  assert.ok(parser.parse('root = FileExplorer({runtime:"",cwd:"/tmp"})').meta.errors.length);
  assert.equal(Exec.params, ExecParams);
  assert.deepEqual(ExecParams.parse(samples.Button.onClick.params), samples.Button.onClick.params);
  assert.throws(() => parseOpenUiUri('openui://Exec?argv=%5B%22pwd%22%5D', components), /Unknown OpenUI prefab/);
});

test('published source examples are working component links validated by the same schemas', async () => {
  for (const component of components) {
    const source = await readFile(new URL(`./${component.name}.tsx`, import.meta.url), 'utf8');
    const href = source.match(/openui:\/\/\S+/)[0];
    assert.equal(parseOpenUiUri(href, components).prefabName, component.name);
  }
});

test('generic schema decoding handles JSON scalars/objects/defaults without changing literal strings', () => {
  const SchemaProbe = defineComponent({ name: 'SchemaProbe', description: '', props: z.object({
    text: z.string(), enabled: z.boolean(), count: z.number().int(), options: z.object({ urls: z.array(z.string()) }),
    nullable: z.number().nullable(), omitted: z.boolean().default(true), coerced: z.coerce.number().optional(),
  }), component: () => null });
  const props = { text: '[1,2]', enabled: false, count: 2, options: { urls: [samples.WebView.url] }, nullable: null, coerced: '3' };
  assert.deepEqual(parseOpenUiUri(uri('SchemaProbe', props), [SchemaProbe]).props, { ...props, omitted: true, coerced: 3 });
  for (const text of ['true', 'false', 'null', '123', '"quoted"', '{"nested":1}', '']) {
    assert.deepEqual(parseOpenUiUri(uri('Text', { text }), components).props, { text });
  }
  for (const invalid of [{ count: 'oops' }, { count: '2.5' }, { enabled: 'no' }, { options: '[]' }]) {
    assert.throws(() => parseOpenUiUri(uri('SchemaProbe', { ...props, ...invalid }), [SchemaProbe]));
  }
});

test('invalid structured URI values report canonical field errors; arrays are not a string parameter API', () => {
  for (const [name, props, field] of [
    ['Git', { checkouts: '[bad' }, 'checkouts'], ['Git', { checkouts: [{ runtime: '', cwd: 'relative' }] }, 'cwd'],
    ['FileExplorer', { ...samples.FileExplorer, lines: [0] }, 'lines'],
    ['FileExplorer', { ...samples.FileExplorer, lines: ['1'] }, 'lines'],
    ['FileExplorer', { ...samples.FileExplorer, lines: [1, 2, 3] }, 'lines'],
    ['Chart', { ...samples.Chart, values: [-1, 2] }, 'values'], ['Chart', { ...samples.Chart, values: ['1', '2'] }, 'values'],
    ['Chart', { ...samples.Chart, labels: [1, 2] }, 'labels'], ['Button', { label: 'Run', onClick: 'not JSON' }, 'onClick'],
  ]) assert.throws(() => parseOpenUiUri(uri(name, props), components), new RegExp(field));
  const chart = components.find(component => component.name === 'Chart');
  assert.equal(chart.props.safeParse({ ...samples.Chart, labels: '["Focus","Rest"]', values: '[40,60]' }).success, false);
  for (const name of ['Git', 'FileExplorer']) {
    assert.equal(parseOpenUiUri(uri(name, { ...samples[name], lines: null }), components).props.lines, null);
  }
});

test('URL handling remains native and component names have no aliases', () => {
  for (const slug of ['file-explorer', 'fleet-stats', 'Missing']) assert.throws(() => parseOpenUiUri(`openui://${slug}`, components), /Unknown OpenUI prefab/);
  assert.throws(() => parseOpenUiUri('openui://FileExplorer?root=not-an-alias', components), /runtime|cwd/);
  for (const href of ['file:///notes/a', 'https://example.com/', 'siyuan://blocks/document', 'vscode://file/a', '/relative']) {
    assert.equal(parseOpenUiUri(href, components), null);
  }
});
