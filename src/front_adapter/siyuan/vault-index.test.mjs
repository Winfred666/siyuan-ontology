import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';

const compile = async name => ts.transpileModule(await readFile(new URL(`./${name}.ts`, import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } }).outputText;
const moduleURL = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const nodeTypeURL = moduleURL(await compile('node-type'));
const { readVaultIndex } = await import(moduleURL((await compile('vault-index')).replace('"./node-type"', JSON.stringify(nodeTypeURL)).replace('"../../front/fcomponent/a2ui-model"', JSON.stringify(new URL('../../front/fcomponent/a2ui-model.ts', import.meta.url).href))));

const documents = [
  { id: 'parent', content: 'Parent', box: 'box', path: '/parent.sy' },
  { id: 'doc', content: 'Dashboard', box: 'box', path: '/parent/doc.sy' },
  { id: 'empty', content: 'Empty', box: 'box', path: '/empty.sy' },
  { id: 'ordinary', content: 'Ordinary.a2ui', box: 'box', path: '/ordinary.sy' },
];
const block = (id, language, content) => ({ id, root_id: 'doc', content, markdown: '```' + language + '\n' + content + '\n```' });

test('A2UI definitions alone select views while native types and filenames remain independent', async t => {
  const payload = text => JSON.stringify([{ version: '1.0', createSurface: { surfaceId: 'main', components: [{ id: 'root', component: 'Text', text }] } }]);
  let first = payload('first') + '\n';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (route, options) => {
    const body = JSON.parse(options.body);
    calls.push({ route, body });
    let result;
    if (route === '/api/attr/getBlockAttrs') result = body.id === 'doc' ? { 'custom-ontology-type': 'project', icon: '1f680' } : body.id === 'empty' ? { 'custom-ontology-type': 'a2ui' } : {};
    else if (route === '/api/block/getBlockIndex') result = { later: 4, first: 2 }[body.id];
    else if (body.stmt.includes('FROM refs')) result = [{ source: 'doc', target: 'ordinary' }];
    else if (body.stmt.includes('FROM spans')) result = [];
    else if (body.stmt.includes("type = 'c'")) result = [block('later', 'json', payload('later')),
      block('ignored', 'json', '{"cwd":"/metadata-not-a-definition"}'), block('first', 'a2ui', first)];
    else result = documents;
    return Response.json({ code: 0, data: result });
  });
  const graph = await readVaultIndex();
  assert.deepEqual(graph.nodes.find(node => node.id === 'doc'), { id: 'doc', label: 'Dashboard', parentId: 'parent', nodeType: 'project', icon: '1f680', prefab: { type: 'a2ui', payload: first } });
  assert.equal(graph.nodes.find(node => node.id === 'empty').prefab, undefined);
  assert.equal(graph.nodes.find(node => node.id === 'ordinary').prefab, undefined);
  assert.ok(graph.edges.some(edge => edge.id === 'hierarchy:parent:doc'));
  assert.ok(graph.edges.some(edge => edge.id === 'reference:doc:ordinary'));
  assert.equal(calls.filter(call => call.route === '/api/block/getBlockIndex').length, 2);
  assert.equal(calls.filter(call => call.route === '/api/attr/getBlockAttrs').length, documents.length);
  assert.ok(calls.every(call => !call.body.stmt?.includes('attributes')));
  first = payload('saved new raw payload');
  assert.equal((await readVaultIndex()).nodes.find(node => node.id === 'doc').prefab.payload, first);
});

test('native Markdown links resolve block endpoints to documents and share reference deduplication', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE blocks (id TEXT, root_id TEXT, type TEXT, content TEXT, box TEXT, path TEXT, markdown TEXT);
    CREATE TABLE refs (root_id TEXT, def_block_root_id TEXT);
    CREATE TABLE spans (block_id TEXT, root_id TEXT, type TEXT, markdown TEXT);`);
  const [frame, left, right, outside, leftBlock, rightBlock] = ['aaaaaaa', 'bbbbbbb', 'ccccccc', 'ddddddd', 'eeeeeee', 'fffffff']
    .map(suffix => `20261205000000-${suffix}`);
  const insertBlock = db.prepare('INSERT INTO blocks VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const [id, path] of [[frame, `/${frame}.sy`], [left, `/${frame}/${left}.sy`],
    [right, `/${frame}/${right}.sy`], [outside, `/${outside}.sy`]]) {
    insertBlock.run(id, id, 'd', id, 'box', path, '');
  }
  for (const [id, root] of [[leftBlock, left], [rightBlock, right]]) insertBlock.run(id, root, 'p', '', 'box', '', '');
  db.prepare('INSERT INTO refs VALUES (?, ?)').run(left, right);
  const insertSpan = db.prepare('INSERT INTO spans VALUES (?, ?, ?, ?)');
  for (const [block, root, target] of [[leftBlock, left, rightBlock], [leftBlock, left, right],
    [rightBlock, right, leftBlock], [outside, outside, rightBlock], [frame, frame, right]]) {
    insertSpan.run(block, root, 'textmark a', `[native](siyuan://blocks/${target})`);
  }
  insertSpan.run(leftBlock, left, 'textmark a strong', `[bold](siyuan://blocks/${outside})`);
  insertSpan.run(leftBlock, left, 'textmark a', '[external](https://example.org/)');
  insertSpan.run(leftBlock, left, 'textmark code', `[example](siyuan://blocks/${frame})`);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (route, options) => {
    calls.push(route);
    const body = JSON.parse(options.body);
    return Response.json({ code: 0, data: route === '/api/query/sql' ? db.prepare(body.stmt).all() : {} });
  });
  const graph = await readVaultIndex();
  assert.deepEqual(graph.edges.filter(edge => edge.id.startsWith('reference:')).map(edge => [edge.source, edge.target]).sort(),
    [[left, right], [right, left], [outside, right], [frame, right], [left, outside]].sort());
  assert.deepEqual(graph.edges.filter(edge => edge.id.startsWith('hierarchy:')).map(edge => [edge.source, edge.target]).sort(),
    [[frame, left], [frame, right]].sort());
  assert.equal(graph.edges.filter(edge => edge.source === left && edge.target === right).length, 1);
  assert.ok(calls.every(route => route === '/api/query/sql' || route === '/api/attr/getBlockAttrs'));
});

test('failed native reads do not silently replace a prefab with empty content', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: -1, msg: 'index unavailable' }));
  await assert.rejects(readVaultIndex(), /index unavailable/);
});

test('native custom blocks and code fences share ordered raw payload selection without conversion', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE blocks (id TEXT, root_id TEXT, type TEXT, content TEXT, box TEXT, path TEXT, markdown TEXT);
    CREATE TABLE refs (root_id TEXT, def_block_root_id TEXT);
    CREATE TABLE spans (root_id TEXT, type TEXT, markdown TEXT);`);
  const payload = text => JSON.stringify({ version: '1.0', createSurface: { surfaceId: 'main',
    components: [{ id: 'root', component: 'Text', text }] } });
  const raw = payload('native') + '\n' + JSON.stringify({ version: '1.0', updateDataModel: { surfaceId: 'main', value: { text: 'authored' } } }) + '\n';
  const insert = db.prepare('INSERT INTO blocks VALUES (?, ?, ?, ?, ?, ?, ?)');
  insert.run('doc', 'doc', 'd', 'Document', 'box', '/doc.sy', '');
  insert.run('native', 'doc', 'custom', raw, 'box', '', ';;;ontology/a2ui\n' + raw + ';;;');
  insert.run('other', 'doc', 'custom', payload('other plugin'), 'box', '', ';;;other/a2ui\n' + payload('other plugin') + '\n;;;');
  insert.run('invalid', 'doc', 'custom', 'broken json', 'box', '', ';;;ontology/a2ui\nbroken json\n;;;');
  insert.run('code', 'doc', 'c', payload('code'), 'box', '', '```json\n' + payload('code') + '\n```');
  let nativeFirst = true;
  t.mock.method(globalThis, 'fetch', async (route, options) => {
    const body = JSON.parse(options.body);
    if (route === '/api/query/sql') return Response.json({ code: 0, data: db.prepare(body.stmt).all() });
    if (route === '/api/block/getBlockIndex') return Response.json({ code: 0, data: (body.id === 'native') === nativeFirst ? 1 : 2 });
    assert.equal(route, '/api/attr/getBlockAttrs');
    return Response.json({ code: 0, data: {} });
  });
  assert.equal((await readVaultIndex()).nodes[0].prefab.payload, raw);
  nativeFirst = false;
  assert.equal((await readVaultIndex()).nodes[0].prefab.payload, payload('code'));
  nativeFirst = true;
  const edited = payload('source reloaded');
  db.prepare('UPDATE blocks SET content = ?, markdown = ? WHERE id = ?').run(edited, ';;;ontology/a2ui\n' + edited + '\n;;;', 'native');
  assert.equal((await readVaultIndex()).nodes[0].prefab.payload, edited);
  assert.equal(db.prepare("SELECT content FROM blocks WHERE id = 'code'").get().content, payload('code'));
});
