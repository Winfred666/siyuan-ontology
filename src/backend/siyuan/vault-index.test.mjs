import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { SiYuanProtocol } from '../../contracts/pending-batch.ts';

import { registerHooks } from 'node:module';
const hooks = registerHooks({ resolve(name, context, next) {
  return next(name.startsWith('.') && !/\.\w+$/.test(name) ? name + '.ts' : name, context);
} });
const { createPluginBackend } = await import('./backend.ts');
hooks.deregister();
const backend = createPluginBackend({ client: { fetch: (...args) => globalThis.fetch(...args) } });
const { readVaultIndex } = backend;

test('native Markdown links resolve block endpoints to documents and share reference deduplication', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.prepare("CREATE TABLE blocks (id TEXT, root_id TEXT, type TEXT, content TEXT, box TEXT, path TEXT, markdown TEXT, tag TEXT DEFAULT '')").run();
  db.prepare('CREATE TABLE refs (root_id TEXT, def_block_root_id TEXT)').run();
  db.prepare('CREATE TABLE spans (block_id TEXT, root_id TEXT, type TEXT, markdown TEXT)').run();
  const [frame, left, right, outside, leftBlock, rightBlock] = ['aaaaaaa', 'bbbbbbb', 'ccccccc', 'ddddddd', 'eeeeeee', 'fffffff']
    .map(suffix => `20261205000000-${suffix}`);
  const insertBlock = db.prepare('INSERT INTO blocks (id, root_id, type, content, box, path, markdown) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const [id, path] of [[frame, `/${frame}.sy`], [left, `/${frame}/${left}.sy`],
    [right, `/${frame}/${right}.sy`], [outside, `/${outside}.sy`]]) {
    insertBlock.run(id, id, 'd', id, 'box', path, '');
  }
  for (const [id, root] of [[leftBlock, left], [rightBlock, right]]) insertBlock.run(id, root, 'p', '', 'box', '', '');
  db.prepare('INSERT INTO refs VALUES (?, ?)').run(left, right);
  const insertSpan = db.prepare('INSERT INTO spans VALUES (?, ?, ?, ?)');
  const blockUri = id => `${SiYuanProtocol.value}//blocks/${id}`;
  for (const [block, root, target] of [[leftBlock, left, rightBlock], [leftBlock, left, right],
    [rightBlock, right, leftBlock], [outside, outside, rightBlock], [frame, frame, right]]) {
    insertSpan.run(block, root, 'textmark a', `[native](${blockUri(target)})`);
  }
  insertSpan.run(leftBlock, left, 'textmark a strong', `[bold](${blockUri(outside)})`);
  insertSpan.run(leftBlock, left, 'textmark a', '[external](https://example.org/)');
  insertSpan.run(leftBlock, left, 'textmark code', `[example](${blockUri(frame)})`);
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

test('index forwards only the first native D2 or OpenUI block in document order, with its source unchanged', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.prepare("CREATE TABLE blocks (id TEXT, root_id TEXT, type TEXT, content TEXT, box TEXT, path TEXT, markdown TEXT, tag TEXT DEFAULT '')").run();
  db.prepare('CREATE TABLE refs (root_id TEXT, def_block_root_id TEXT)').run();
  db.prepare('CREATE TABLE spans (root_id TEXT, type TEXT, markdown TEXT)').run();
  const insert = db.prepare('INSERT INTO blocks (id, root_id, type, content, box, path, markdown) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insert.run('doc', 'doc', 'd', 'Document', 'box', '/doc.sy', '');
  const diagram = '  a -> b\n  b.link: https://example.org/\n';
  for (const [id, type, source, prefix] of [['native', 'custom', 'root = Text("native")', ';;;ontology/openui'],
    ['invalid', 'custom', 'broken source', ';;;ontology/openui'],
    ['diagram', 'c', diagram, '```d2'],
    ['similar', 'c', 'not D2\n', '```d2x'],
    ['other', 'custom', 'root = Text("other")', ';;;other/openui'],
    ['code', 'c', 'root = Text("code")\n', '```openui'],
    ['json', 'c', '{"type":"Text","text":"old"}\n', '```json'],
    ['alias', 'custom', 'root = Text("alias")', ';;;openui'],
    ['old', 'custom', '{"surfaceUpdate":{}}', ';;;ontology/a2ui']]) {
    insert.run(id, 'doc', type, source, 'box', '', prefix + '\n' + source + (type === 'c' ? '```' : '\n;;;'));
  }
  db.prepare("UPDATE blocks SET tag = ? WHERE id = 'doc'").run('#research# #type/project# #favorite#');
  let first = 'native';
  t.mock.method(globalThis, 'fetch', async (route, options) => {
    const body = JSON.parse(options.body);
    if (route === '/api/query/sql') return Response.json({ code: 0, data: db.prepare(body.stmt).all() });
    if (route === '/api/block/getBlockIndex') return Response.json({ code: 0, data: body.id === first ? 1 : 2 });
    assert.equal(route, '/api/attr/getBlockAttrs');
    return Response.json({ code: 0, data: { icon: '1f680', tags: 'type/not-the-sql-index' } });
  });
  let node = (await readVaultIndex()).nodes[0];
  assert.equal(node.icon, '1f680');
  assert.equal(node.nodeType, 'project');
  assert.deepEqual(node.prefab, { type: 'openui', source: 'root = Text("native")', blockId: 'native' });
  assert.equal(node.d2, undefined);
  first = 'diagram';
  node = (await readVaultIndex()).nodes[0];
  assert.deepEqual(node.d2, { blockId: 'diagram', source: diagram });
  assert.equal(node.prefab, undefined);
  first = 'invalid';
  assert.deepEqual((await readVaultIndex()).nodes[0].prefab, { type: 'openui', source: 'broken source', blockId: 'invalid' });
  db.prepare("DELETE FROM blocks WHERE id IN ('native', 'invalid', 'diagram')").run();
  node = (await readVaultIndex()).nodes[0];
  assert.equal(node.prefab, undefined);
  assert.equal(node.d2, undefined);
  assert.equal(db.prepare("SELECT content FROM blocks WHERE id = 'code'").get().content, 'root = Text("code")\n');
  db.prepare("UPDATE blocks SET tag = ? WHERE id = 'doc'").run('#topic/project# #prototype#');
  assert.equal((await readVaultIndex()).nodes[0].nodeType, undefined);
});
