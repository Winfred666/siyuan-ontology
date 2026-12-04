import assert from 'node:assert/strict';
import test from 'node:test';
import { dataAt, resolveData, readA2UISurfaces } from './a2ui-model.ts';

const message = body => ({ version: '1.0', ...body });
const create = message({ createSurface: { surfaceId: 'main' } });
const update = components => message({ updateComponents: { surfaceId: 'main', components } });
const data = (value, path) => message({ updateDataModel: { surfaceId: 'main', value, path } });

test('JSON arrays and JSONL replay ordered component and data updates independently per surface', () => {
  const messages = [create, update([{ id: 'root', component: 'Text', text: { '@path': '/name' } }]),
    data({ name: 'old', nested: { 'a/b': 'before', remove: true }, list: ['a', 'b'] }),
    data('new', '/name'), data('after', '/nested/a~1b'), data(null, '/nested/remove'), data(null, '/list/0'),
    update([{ id: 'root', component: 'Text', text: 'replacement' }]),
    message({ createSurface: { surfaceId: 'second', dataModel: { name: 'second' },
      components: [{ id: 'root', component: 'Column', children: ['child'] }, { id: 'child', component: 'Text', text: 'inline' }] } })];
  for (const payload of [messages, JSON.stringify(messages), messages.map(value => JSON.stringify(value)).join('\n\n')]) {
    const [main, second] = readA2UISurfaces(payload);
    assert.equal(main.components.get('root').text, 'replacement');
    assert.equal(dataAt(main.data, '/name'), 'new');
    assert.equal(dataAt(main.data, '/nested/a~1b'), 'after');
    assert.equal(dataAt(main.data, '/nested/remove'), undefined);
    assert.deepEqual(dataAt(main.data, '/list'), ['b']);
    assert.equal(second.components.get('child').text, 'inline');
    assert.equal(dataAt(second.data, '/name'), 'second');
  }
});

test('root replacement, null deletion and escaped pointer segments do not mutate payload input', () => {
  const initial = { values: [1, 2] };
  const [surface] = readA2UISurfaces([create, data(initial), data(3, '/values/1'), data({ 'a~b': 'escaped' }, '/')]);
  assert.deepEqual(initial, { values: [1, 2] });
  assert.equal(dataAt(surface.data, '/a~0b'), 'escaped');
  const [deleted] = readA2UISurfaces([create, data(null)]);
  assert.equal(deleted.data, null);
});

test('invalid or retired envelopes are visible errors, not a second protocol', () => {
  for (const payload of ['', 'not json', '[]', JSON.stringify([{ version: '0.8', surfaceUpdate: {} }]),
    JSON.stringify([{ version: '1.0', createSurface: {}, updateComponents: {} }]),
    JSON.stringify([update([{ id: 'root', component: 'Text' }])]),
    JSON.stringify([create, create]), JSON.stringify([create, update([{ component: 'Text' }])]),
    JSON.stringify([create, data('bad', '/bad~2pointer')])]) {
    assert.throws(() => readA2UISurfaces(payload));
  }
});

test('standard bindings keep absolute root paths and relative template scope distinct', () => {
  const root = { title: 'Root', users: [{ title: 'Local' }] };
  assert.equal(resolveData(root, '/title', root.users[0]), 'Root');
  assert.equal(resolveData(root, 'title', root.users[0]), 'Local');
});

test('two-way writes preserve sibling fields, null values and template paths without mutating hydration data', async () => {
  const { bindingPath, writeData } = await import('./a2ui-model.ts');
  const initial = { users: [{ name: 'first' }, { name: 'second' }], enabled: false, result: {} };
  const path = bindingPath({ '@path': 'name' }, '/users/1');
  assert.equal(path, '/users/1/name');
  const edited = writeData(initial, path, 'edited');
  assert.deepEqual(initial.users.map(item => item.name), ['first', 'second']);
  assert.deepEqual(edited.users.map(item => item.name), ['first', 'edited']);
  assert.equal(bindingPath({ '@path': '' }, '/users/1'), '/users/1');
  assert.equal(bindingPath({ '@path': '/enabled' }, '/users/1'), '/enabled');
  assert.equal(dataAt(writeData(edited, '/result', { exit_code: null }), '/result/exit_code'), null);
  assert.equal(dataAt(writeData(edited, '/users/0', null), '/users/0'), null);
  assert.throws(() => bindingPath('not a binding'));
  assert.throws(() => bindingPath({ '@path': '/bad~2path' }));
});

test('standard validation calls evaluate without effects', async () => {
  const { evaluate, textValue, booleanValue } = await import('./a2ui-model.ts');
  const path = name => ({ '@path': name });
  const call = (name, args) => ({ '@call': name, args });
  const data = { input: '', number: '4', output: '[{"name":"answer","count":2}]' };
  assert.deepEqual(evaluate(call('required', { value: path('/input') }), data), { valid: false });
  assert.deepEqual(evaluate(call('numeric', { value: path('/number'), min: 1, max: 5 }), data), { valid: true });
  assert.deepEqual(evaluate(call('length', { value: 'abcd', min: 2, max: 3 }), data), { valid: false });
  for (const value of [undefined, path('/missing'), { '@path': 3 }, call('exec', { argv: ['tool'] }),
    call('setValue', { path: '/input', value: 'bad' }),
    { '@call': 'required', catalogId: 'wrong', args: { value: true } }]) assert.throws(() => evaluate(value, data));
  assert.throws(() => textValue(path('/absent'), data));
  assert.throws(() => booleanValue('yes', data));
  assert.equal(data.input, '');
});
