import assert from 'node:assert/strict';
import test from 'node:test';
import { defineComponent } from '@openuidev/react-lang';
import { openuiLibrary } from '@openuidev/react-ui/genui-lib';
import { z } from 'zod/v4';
import { parseOpenUiUri } from '../../frontend_core/fgeneral/openui-uri.ts';
const components = Object.values(openuiLibrary.components);
const uri = (name, props) => `openui://${name}?${new URLSearchParams(Object.entries(props)
  .map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))}`;

test('generic schema decoding handles JSON scalars/objects/defaults without changing literal strings', () => {
  const SchemaProbe = defineComponent({ name: 'SchemaProbe', description: '', props: z.object({
    text: z.string(), enabled: z.boolean(), count: z.number().int(), options: z.object({ urls: z.array(z.string()) }),
    nullable: z.number().nullable(), omitted: z.boolean().default(true), coerced: z.coerce.number().optional(),
  }), component: () => null });
  const props = { text: '[1,2]', enabled: false, count: 2, options: { urls: ['https://example.com/a?q="quoted"&part=2#section'] }, nullable: null, coerced: '3' };
  assert.deepEqual(parseOpenUiUri(uri('SchemaProbe', props), [SchemaProbe]).props, { ...props, omitted: true, coerced: 3 });
  for (const text of ['true', 'false', 'null', '123', '"quoted"', '{"nested":1}', '']) {
    assert.equal(parseOpenUiUri(uri('Text', { value: text }), components).props.value, text);
  }
  for (const invalid of [{ count: 'oops' }, { count: '2.5' }, { enabled: 'no' }, { options: '[]' }]) {
    assert.throws(() => parseOpenUiUri(uri('SchemaProbe', { ...props, ...invalid }), [SchemaProbe]));
  }
});

test('URL handling remains native and component names have no aliases', () => {
  for (const slug of ['text-view', 'Missing']) assert.throws(() => parseOpenUiUri(`openui://${slug}`, components), /Unknown OpenUI prefab/);
  assert.throws(() => parseOpenUiUri('openui://Text?label=not-an-alias', components), /value/);
  for (const href of ['file:///notes/a', 'https://example.com/', 'siyuan://blocks/document', 'vscode://file/a', '/relative']) {
    assert.equal(parseOpenUiUri(href, components), null);
  }
});
