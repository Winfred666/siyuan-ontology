import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const compile = async name => ts.transpileModule(await readFile(new URL(`./${name}.ts`, import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText;
const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const nodeTypeURL = moduleURL(await compile('node-type'));
const { readVaultIndex } = await import(moduleURL((await compile('vault-index')).replace('"./node-type"', JSON.stringify(nodeTypeURL))));

const documents = [
  { id: 'parent', content: 'Parent', box: 'box', path: '/parent.sy' },
  { id: 'doc', content: 'Dashboard.a2ui', box: 'box', path: '/parent/doc.sy' },
  { id: 'empty', content: 'Empty.a2ui', box: 'box', path: '/empty.sy' },
  { id: 'ordinary', content: 'Ordinary', box: 'box', path: '/ordinary.sy' },
];
const block = (id, language, content) => ({ id, root_id: 'doc', content, markdown: '```' + language + '\n' + content + '\n```' });

test('projection combines native custom-type with the first native-order A2UI payload, never legacy attributes', async t => {
  let first = 'first raw JSONL\n';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (route, options) => {
    const body = JSON.parse(options.body);
    calls.push({ route, body });
    let result;
    if (route === '/api/attr/getBlockAttrs') result = body.id === 'doc' ? { 'custom-type': 'project' } : {};
    else if (route === '/api/block/getBlockIndex') result = { later: 4, first: 2 }[body.id];
    else if (body.stmt.includes('FROM refs')) result = [{ source: 'doc', target: 'ordinary' }];
    else if (body.stmt.includes('c.type')) result = [block('later', 'json', 'later payload'), block('ignored', 'text', 'ignored'), block('first', 'jsonl', first)];
    else result = documents;
    return Response.json({ code: 0, data: result });
  });
  const graph = await readVaultIndex();
  assert.deepEqual(graph.nodes.find(node => node.id === 'doc'), { id: 'doc', label: 'Dashboard.a2ui', parentId: 'parent', nodeType: 'project', prefab: { type: 'a2ui', payload: first } });
  assert.deepEqual(graph.nodes.find(node => node.id === 'empty').prefab, { type: 'a2ui', payload: '' });
  assert.equal(graph.nodes.find(node => node.id === 'ordinary').prefab, undefined);
  assert.ok(graph.edges.some(edge => edge.id === 'hierarchy:parent:doc'));
  assert.ok(graph.edges.some(edge => edge.id === 'reference:doc:ordinary'));
  assert.equal(calls.filter(call => call.route === '/api/block/getBlockIndex').length, 2);
  assert.equal(calls.filter(call => call.route === '/api/attr/getBlockAttrs').length, documents.length);
  assert.ok(calls.every(call => !call.body.stmt?.includes('attributes')));
  first = 'saved new raw payload';
  assert.equal((await readVaultIndex()).nodes.find(node => node.id === 'doc').prefab.payload, first);
});

test('failed native reads do not silently replace a prefab with empty content', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: -1, msg: 'index unavailable' }));
  await assert.rejects(readVaultIndex(), /index unavailable/);
});
