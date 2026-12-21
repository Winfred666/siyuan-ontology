import assert from 'node:assert/strict';
import test from 'node:test';
import { defineComponent } from '@openuidev/react-lang';
import { openuiLibrary } from '@openuidev/react-ui/genui-lib';
import { z } from 'zod/v4';
import { openExternal } from './desktop.ts';
import { parseLink, parseOpenUiUri } from '../../frontend_core/fgeneral/openui-uri.ts';
const parse = (href, components) => parseOpenUiUri(parseLink(href), components);
const components = Object.values(openuiLibrary.components);
const uri = (name, props) => `openui://${name}?${new URLSearchParams(Object.entries(props)
  .map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))}`;

test('generic schema decoding handles JSON scalars/objects/defaults without changing literal strings', () => {
  const SchemaProbe = defineComponent({ name: 'SchemaProbe', description: '', props: z.object({
    text: z.string(), enabled: z.boolean(), count: z.number().int(), options: z.object({ urls: z.array(z.string()) }),
    nullable: z.number().nullable(), omitted: z.boolean().default(true), coerced: z.coerce.number().optional(),
  }), component: () => null });
  const props = { text: '[1,2]', enabled: false, count: 2, options: { urls: ['https://example.com/a?q="quoted"&part=2#section'] }, nullable: null, coerced: '3' };
  assert.deepEqual(parse(uri('SchemaProbe', props), [SchemaProbe]).props, { ...props, omitted: true, coerced: 3 });
  for (const text of ['true', 'false', 'null', '123', '"quoted"', '{"nested":1}', '']) {
    assert.equal(parse(uri('Text', { value: text }), components).props.value, text);
  }
  for (const invalid of [{ count: 'oops' }, { count: '2.5' }, { enabled: 'no' }, { options: '[]' }]) {
    assert.throws(() => parse(uri('SchemaProbe', { ...props, ...invalid }), [SchemaProbe]));
  }
});

test('OpenUI component names have no aliases', () => {
  for (const slug of ['text-view', 'Missing']) assert.throws(() => parse(`openui://${slug}`, components), /Unknown OpenUI prefab/);
  assert.throws(() => parse('openui://Text?label=not-an-alias', components), /value/);
});

test('routes external links without decoding the app target or limiting app names', () => {
  const paper = 'agentero://ui?action=open-path&vault=%2FMy%20Drive&path=papers%2Fsample.pdf%23page%3D6';
  for (const href of [paper, 'remote://mac/a%2Fb', 'other+app.v2://open/Note?key=%2520']) {
    const link = parseLink(href);
    assert.equal(link.kind, 'app');
    assert.equal(link.href, href);
  }
  assert.equal(parseLink('https://example.org').kind, 'web');
  assert.equal(parseLink('assets/example.pdf'), null);
  for (const href of ['JavaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,hello', 'file:///tmp/example']) {
    assert.equal(parseLink(href).kind, 'blocked');
  }
});

test('external links open once in the current host without retrying a denied launch', async t => {
  const original = globalThis.window;
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  const uri = 'agentero://ui?action=open-path&path=paper.pdf%23page%3D6';
  const opened = [];
  globalThis.window = { open: (...args) => opened.push(args) };
  await openExternal(uri);
  globalThis.window.require = () => ({ shell: { async openExternal(href) { opened.push(href); throw Error('denied'); } } });
  await assert.rejects(openExternal(uri), /denied/);
  assert.deepEqual(opened, [[uri, '_blank', 'noopener,noreferrer'], uri]);
});
