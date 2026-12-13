import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { lintPrefabSource } from './prefab-validation.ts';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as jsxRuntime from 'react/jsx-runtime';

const hooks = registerHooks({ resolve(name, context, next) {
    return next(name.startsWith('.') && !/\.\w+$/.test(name) ? name + '.ts' : name, context);
} });
const { createPrefabService } = await import('./prefab-service.ts');
const { compilePrefab } = await import('./prefab-compiler.ts');
hooks.deregister();

const example = '/* openui://Gauge */\n';
const defaults = { 'Gauge.tsx': `${example}import React from 'react';
import { OpenUIEnvironment } from './openui-environment';
export const value: number = 7;
export const compact = true;
export const css = '.custom{display:flex}';
export async function runValue(input: number): Promise<number> { return input + value; }
export default { name: 'Gauge', component: () => <div>{value}</div>, context: OpenUIEnvironment, react: React };` };
const edited = value => defaults['Gauge.tsx'].replace('= 7;', `= ${value};`);

function evaluate(source) {
    const module = { exports: {} };
    const dependencies = { react: React, 'react/jsx-runtime': jsxRuntime, './openui-environment': { OpenUIEnvironment: 'shared-context' } };
    new Function('require', 'module', 'exports', source)(name => dependencies[name], module, module.exports);
    return module.exports;
}

function fixture() {
    let saved, fail = false, writes = 0;
    const api = { storage: {
        async list(path) { return saved ? [{ name: path ? 'accepted.json' : 'prefab-development' }] : []; },
        async get(path) { assert.equal(path, 'prefab-development/accepted.json'); return { json: async () => JSON.parse(saved) }; },
        async put(path, content) {
            assert.equal(path, 'prefab-development/accepted.json');
            if (fail) throw new Error('Write failed');
            await new Promise(resolve => setTimeout(resolve, 5));
            saved = content; writes++;
        },
    } };
    const service = createPrefabService(api, defaults);
    const call = (path, method = 'GET', source) => service.handle({ context: { path },
        request: { method, body: { data: source === undefined ? null : { text: async () => source } } } });
    return { api, service, call, fail: () => { fail = true; }, writes: () => writes };
}
const json = response => response.body.data.data;
const raw = response => response.body.raw.data;

test('single-file TSX preserves host imports, exports and CSS without bundling', async () => {
    const { service, call, writes } = fixture();
    await service.load();
    assert.equal(writes(), 1);
    assert.deepEqual(json(await call('/prefabs')), { files: [{ source: 'Gauge.tsx', compiled: 'Gauge.cjs' }] });
    assert.equal(raw(await call('/prefabs/source/Gauge.tsx')), defaults['Gauge.tsx']);
    const response = await call('/prefabs/compiled/Gauge.cjs');
    assert.equal(response.headers['Cache-Control'][0], 'no-store');
    const module = evaluate(raw(response));
    assert.equal(module.default.react.createElement, React.createElement);
    assert.equal(module.default.name, 'Gauge');
    assert.equal(module.compact, true);
    assert.equal(renderToStaticMarkup(React.createElement(module.default.component)), '<div>7</div>');
    assert.equal(await module.runValue(4), 11);
    assert.equal(module.default.context, 'shared-context');
    assert.equal(module.css, '.custom{display:flex}');
});

test('fresh load seeds bundled sources and compiled artifacts once', async () => {
    const { api, service, writes } = fixture();
    await service.load();
    assert.equal(writes(), 1);
    const saved = await (await api.storage.get('prefab-development/accepted.json')).json();
    assert.deepEqual(saved.sources, defaults);
    assert.equal(saved.compiled['Gauge.cjs'], compilePrefab('Gauge.tsx', defaults['Gauge.tsx']));
});

test('load adds missing defaults without replacing saved user sources', async () => {
    const { api, service, call, writes } = fixture();
    await service.load();
    assert.equal((await call('/prefabs/source/Gauge.tsx', 'PUT', edited(29))).statusCode, 200);
    assert.equal((await call('/prefabs/source/Other.ts', 'PUT', 'export default 3;')).statusCode, 200);
    const before = await (await api.storage.get('prefab-development/accepted.json')).json();
    const beforeReload = writes();
    const restarted = createPrefabService(api, { ...defaults, 'Factory.ts': 'export default 9;' });
    await restarted.load();
    assert.equal(writes(), beforeReload + 1);
    const saved = await (await api.storage.get('prefab-development/accepted.json')).json();
    assert.deepEqual(saved.sources, { ...before.sources, 'Factory.ts': 'export default 9;' });
    assert.equal(saved.compiled['Gauge.cjs'], before.compiled['Gauge.cjs']);
    assert.equal(evaluate(saved.compiled['Factory.cjs']).default, 9);
    const response = await restarted.handle({ context: { path: '/prefabs/compiled/Gauge.cjs' }, request: { method: 'GET' } });
    assert.equal(await evaluate(raw(response)).runValue(1), 30);
});

test('Explorer upgrade commits all nine prior factory helpers once and keeps the installed entry and edits', async () => {
    const names = ['code-input.tsx', 'explorer-tree.css', 'explorer-tree.tsx', 'file-editor.tsx',
        'file-explorer.tsx', 'file-icon.tsx', 'runtime-files.ts', 'runtime-prefabs.css', 'runtime-tree.tsx', 'scm-workspace.tsx'];
    const sourceFile = name => readFileSync(new URL('../../frontend_prefabs/' + name, import.meta.url), 'utf8');
    const old = {}, current = {};
    for (const name of names) {
        old[name] = execFileSync('git', ['show', '85a14217f5b0b7bb7633113394ee37e65de639b0:src/frontend_prefabs/' + name], { encoding: 'utf8' });
        current[name] = sourceFile(name);
    }
    const retained = {
        'FileExplorer.tsx': '/* openui://FileExplorer?runtime=mac&cwd=/tmp */\nexport default { name: "FileExplorer", props: { runtime: "mac", cwd: "/tmp" } };',
        'Gauge.tsx': edited(42),
    };
    const factory = { ...defaults, ...current, 'FileExplorer.tsx': sourceFile('FileExplorer.tsx') };
    const path = 'prefab-development/accepted.json';
    const { api, writes, fail } = fixture();
    const read = async () => (await api.storage.get(path)).json();
    await createPrefabService(api, { ...old, ...retained }).load();
    const before = await read();
    const service = createPrefabService(api, factory);
    await service.load();
    const upgraded = await read();
    assert.equal(writes(), 2);
    assert.deepEqual(upgraded.sources, { ...current, ...retained });
    for (const [name, source] of Object.entries(upgraded.sources)) {
        assert.equal(upgraded.compiled[name.replace(/\.tsx?$/, '.cjs')], compilePrefab(name, source));
    }
    await createPrefabService(api, factory).load();
    assert.equal(writes(), 2);
    assert.deepEqual(await read(), upgraded);

    const combined = fixture();
    const legacy = { sources: { ...before.sources, 'Button.tsx': 'retired' },
        compiled: { ...before.compiled, 'Button.cjs': 'retired', 'Gauge.cjs': 'accepted' } };
    await combined.api.storage.put(path, JSON.stringify(legacy));
    const refreshed = createPrefabService(combined.api, factory);
    await refreshed.load();
    const persisted = await (await combined.api.storage.get(path)).json();
    assert.equal(combined.writes(), 2);
    assert.deepEqual(persisted.sources, upgraded.sources);
    assert.deepEqual(persisted.compiled, { ...upgraded.compiled, 'Gauge.cjs': 'accepted' });

    const customized = fixture();
    const customGit = old['scm-workspace.tsx'] + ' ';
    await createPrefabService(customized.api, { ...old, 'scm-workspace.tsx': customGit }).load();
    const withEdit = createPrefabService(customized.api, factory);
    await withEdit.load();
    assert.equal(withEdit.source('scm-workspace.tsx'), customGit);
    assert.equal(withEdit.source('file-icon.tsx'), current['file-icon.tsx']);

    const changed = { ...old, ...retained, 'runtime-tree.tsx': old['runtime-tree.tsx'] + ' ' };
    await api.storage.put(path, JSON.stringify({ ...before, sources: changed }));
    await service.load();
    assert.equal(writes(), 3);
    for (const name of names) assert.equal(service.source(name), changed[name]);

    await api.storage.put(path, JSON.stringify(before));
    const invalid = createPrefabService(api, { ...factory, 'runtime-tree.tsx': 'const broken = ;' });
    await invalid.load();
    assert.equal(writes(), 4);
    for (const name of names) assert.equal(invalid.source(name), old[name]);

    fail();
    await service.load();
    assert.deepEqual(await read(), before);
    for (const name of names) assert.equal(service.source(name), old[name]);
    assert.deepEqual(raw(await service.handle({ context: { path: '/prefabs/compiled/file-editor.cjs' },
        request: { method: 'GET' } })), before.compiled['file-editor.cjs']);
});

test('only the unedited Diagram factory upgrades its source and CJS once', async () => {
    const name = 'Diagram.tsx';
    const old = execFileSync('git', ['show', '9618e6d87d1585caf59830ae77c884a4ad2238f6:src/frontend_prefabs/Diagram.tsx'], { encoding: 'utf8' });
    const current = readFileSync(new URL('../../frontend_prefabs/Diagram.tsx', import.meta.url), 'utf8');
    for (const source of [old, old + '\n// local edit']) {
        const { api, writes } = fixture();
        await createPrefabService(api, { [name]: source }).load();
        const service = createPrefabService(api, { [name]: current });
        await service.load();
        await service.load();
        const saved = await (await api.storage.get('prefab-development/accepted.json')).json();
        const expected = source === old ? current : source;
        assert.equal(writes(), source === old ? 2 : 1);
        assert.equal(saved.sources[name], expected);
        assert.equal(saved.compiled['Diagram.cjs'], compilePrefab(name, expected));
    }
});

test('upgrade removes retired source and CJS pairs once and preserves unrelated edits', async () => {
    const { api, service, call, writes } = fixture();
    const path = 'prefab-development/accepted.json';
    const sources = { 'Gauge.tsx': edited(29), 'helper.ts': 'export default 9;' };
    const compiled = { 'Gauge.cjs': compilePrefab('Gauge.tsx', sources['Gauge.tsx']), 'helper.cjs': compilePrefab('helper.ts', sources['helper.ts']) };
    const saved = { sources: { ...sources }, compiled: { ...compiled, 'Stack.cjs': 'orphan' } };
    for (const name of ['Button', 'Input', 'Text']) {
        saved.sources[name + '.tsx'] = 'retired';
        saved.compiled[name + '.cjs'] = 'retired';
    }
    await api.storage.put(path, JSON.stringify(saved));
    await service.load();
    await service.load();
    assert.equal(writes(), 2);
    assert.deepEqual(await (await api.storage.get(path)).json(), { sources, compiled });
    assert.deepEqual(json(await call('/prefabs/compiled')).compiled, compiled);
    assert.equal((await call('/prefabs/source/Button.tsx', 'PUT', defaults['Gauge.tsx'])).statusCode, 400);

    const blocked = fixture();
    await blocked.api.storage.put(path, JSON.stringify(saved));
    blocked.fail();
    await assert.rejects(blocked.service.load(), /Write failed/);
    assert.deepEqual(await (await blocked.api.storage.get(path)).json(), saved);
});

test('a failed recompile falls back only to nonretired saved modules', async () => {
    const { api, service, call } = fixture();
    const path = 'prefab-development/accepted.json';
    await api.storage.put(path, JSON.stringify({ sources: { 'old.ts': 'const x = ;', 'Text.tsx': 'old' },
        compiled: { 'old.cjs': 'accepted', 'Text.cjs': 'old' } }));
    await service.load();
    assert.deepEqual(json(await call('/prefabs/compiled')).compiled, { 'old.cjs': 'accepted' });
    assert.deepEqual((await (await api.storage.get(path)).json()).sources, { 'old.ts': 'const x = ;' });
});

test('unchanged reload does not write, regardless of compiled key order', async () => {
    const { api, service, call, writes } = fixture();
    await service.load();
    await call('/prefabs/source/Other.ts', 'PUT', 'export default 3;');
    const saved = await (await api.storage.get('prefab-development/accepted.json')).json();
    saved.compiled = Object.fromEntries(Object.entries(saved.compiled).reverse());
    await api.storage.put('prefab-development/accepted.json', JSON.stringify(saved));
    const beforeReload = writes();
    const restarted = createPrefabService(api, defaults);
    await restarted.load();
    await restarted.load();
    assert.equal(writes(), beforeReload);
    assert.deepEqual(await (await api.storage.get('prefab-development/accepted.json')).json(), saved);
});

const schema = `import { defineComponent } from '@openuidev/lang-core';
import { z } from 'zod/v4';
export default defineComponent({ name: 'Meter', description: 'Reading', props: z.object({ value: z.number() }), component: null });`;
const renderer = `/* openui://Meter?value=1 */
import { defineComponent } from '@openuidev/react-lang';
import model from './Meter.schema';
export default defineComponent({ ...model, component: ({ props }) => <span>{props.value}</span> });`;
const action = `import { defineAction } from '@openuidev/lang-core';
import { z } from 'zod';
export default defineAction({ name: 'RecordValue', description: 'Record', params: z.object({ value: z.number() }) });`;
const handler = `import { defineAction } from '@openuidev/react-lang';
import model from './RecordValue.schema';
export default defineAction({ ...model });`;

test('split components and actions compile to separate sibling CJS modules and survive reload', async () => {
    const { api, service, call } = fixture();
    await service.load();
    for (const [name, source] of Object.entries({
        'Meter.schema.ts': schema, 'Meter.tsx': renderer,
        'RecordValue.schema.ts': action, 'RecordValue.ts': handler,
    })) {
        const response = await call('/prefabs/source/' + name, 'PUT', source);
        assert.equal(response.statusCode, 200, JSON.stringify(json(response)));
    }
    const restarted = createPrefabService(api, defaults);
    await restarted.load();
    for (const name of ['Meter', 'RecordValue']) {
        assert.equal(restarted.source(name + '.schema.ts'), name === 'Meter' ? schema : action);
        assert.match(raw(await call('/prefabs/compiled/' + name + '.schema.cjs')), /require\(["']@openuidev\/lang-core["']\)/);
        assert.ok(raw(await call('/prefabs/compiled/' + name + '.cjs')).includes('./' + name + '.schema'));
    }
});

test('split definitions reject name, sibling, spread and URI mismatches before writing', async () => {
    const { service, call, writes } = fixture();
    await service.load();
    for (const [file, source, reason] of [
        ['Other.schema.ts', schema, /Schema name/],
        ['Meter.schema.ts', schema.replace('component: null', 'component: () => null'), /headless/],
        ['Meter.tsx', renderer.replace('./Meter.schema', './Other.schema'), /Spread/],
        ['Meter.tsx', renderer.replace('...model', '...other'), /Spread/],
        ['Meter.tsx', renderer.replace('...model', "...model, name: 'Other'"), /Spread/],
        ['Meter.tsx', renderer.replace('openui://Meter', 'openui://Other'), /openui:\/\/Meter/],
        ['RecordValue.ts', handler.replace('...model', ''), /Spread/],
    ]) {
        const response = await call('/prefabs/source/' + file, 'PUT', source);
        assert.equal(response.statusCode, 400, source);
        assert.match(json(response).error, reason);
    }
    assert.equal(writes(), 1);
});

test('repository lint and the compiler reject official names in schemas, renderers and actions', () => {
    for (const [file, source] of [
        ['Card.schema.ts', schema.replace('Meter', 'Card')],
        ['Text.tsx', renderer.replaceAll('Meter', 'Text')],
        ['Slider.ts', handler.replace('RecordValue', 'Slider')],
        ['Alias.tsx', '/* openui://table */ export default { name: "table", component: () => null };'],
    ]) {
        assert.match(lintPrefabSource(file, source).join('\n'), /built-in/);
        assert.throws(() => compilePrefab(file, source), /built-in/);
    }
});

test('headless schemas allow local helpers but not UI imports or DOM access; genui-lib is never bundled', () => {
    assert.doesNotThrow(() => compilePrefab('Meter.schema.ts', "import './units';\n" + schema));
    for (const name of ['react', '@openuidev/react-lang', 'react-dom', './units.css', './runtime-host']) {
        assert.throws(() => compilePrefab('Meter.schema.ts', `import '${name}';\n` + schema), /Forbidden prefab import/);
    }
    assert.throws(() => compilePrefab('Meter.schema.ts', schema + 'void document.body;'), /Headless/);
    for (const [name, source] of [['Meter.schema.ts', schema], ['Meter.tsx', renderer], ['units.ts', '']]) {
        assert.throws(() => compilePrefab(name, source + "export * from '@openuidev/react-ui/genui-lib';"), /Forbidden prefab import/);
    }
});

test('positional props must put required fields before optional and defaulted fields', async () => {
    const { service, call, writes } = fixture();
    await service.load();
    const source = fields => `${example}import { z } from 'zod/v4';
import { defineComponent, reactive } from '@openuidev/react-lang';
const selection = { selected: reactive(z.string().nullable().optional()), rows: reactive(z.array(z.number()).optional()) };
export default defineComponent({ name: 'Gauge', props: z.object({ ${fields} }), component: () => null });`;
    const required = 'items: z.array(z.string().optional())';
    const optional = 'caption: reactive(z.string().optional())';
    const defaulted = 'count: z.number().default(1).describe("Count")';
    const valid = source([required, optional, defaulted, '...selection'].join(', '));
    const path = '/prefabs/source/Gauge.tsx';
    assert.equal((await call(path, 'PUT', valid)).statusCode, 200);
    const compiled = raw(await call('/prefabs/compiled/Gauge.cjs'));
    assert.equal(compiled, compilePrefab('Gauge.tsx', valid));
    const acceptedWrites = writes();
    for (const [field, schema] of [['caption', optional], ['count', defaulted], ['selected', '...selection']]) {
        const response = await call(path, 'PUT', source(`${schema}, ${required}`));
        assert.equal(response.statusCode, 400);
        assert.match(json(response).error, new RegExp(`Move required field "items" before .*"${field}"`));
        assert.equal(writes(), acceptedWrites);
        assert.equal(raw(await call(path)), valid);
        assert.equal(raw(await call('/prefabs/compiled/Gauge.cjs')), compiled);
    }
});

test('lint, transpilation and persistence failures preserve the accepted pair', async () => {
    const { api, service, call, fail } = fixture();
    await service.load();
    assert.equal((await call('/prefabs/source/Gauge.tsx', 'PUT', edited(13))).statusCode, 200);
    const before = raw(await call('/prefabs/compiled/Gauge.cjs'));
    const missing = await call('/prefabs/source/Gauge.tsx', 'PUT', edited(13).replace(example, ''));
    assert.equal(missing.statusCode, 400);
    assert.match(json(missing).error, /Require one openui:\/\/Gauge usage comment/);
    assert.equal(raw(await call('/prefabs/source/Gauge.tsx')), edited(13));
    assert.equal(raw(await call('/prefabs/compiled/Gauge.cjs')), before);
    for (const source of ['const broken = ; export default { name: "Gauge" };', 'import native from "siyuan"; export default native;',
        'import type { Plugin } from "siyuan"; export default 1;', 'void window.siyuan;',
        'import CodeMirror from "@uiw/react-codemirror"; export default CodeMirror;']) {
        assert.equal((await call('/prefabs/source/Gauge.tsx', 'PUT', example + source)).statusCode, 400, source);
        assert.equal(raw(await call('/prefabs/source/Gauge.tsx')), edited(13));
        assert.equal(raw(await call('/prefabs/compiled/Gauge.cjs')), before);
    }
    fail();
    assert.equal((await call('/prefabs/source/Gauge.tsx', 'PUT', edited(99))).statusCode, 400);
    const restarted = createPrefabService(api, defaults);
    await restarted.load();
    const response = await restarted.handle({ context: { path: '/prefabs/compiled/Gauge.cjs' }, request: { method: 'GET' } });
    assert.equal(raw(response), before);
});

test('concurrent writes serialize and readers see only accepted source/CJS pairs', async () => {
    const { service, call } = fixture();
    await service.load();
    const first = call('/prefabs/source/Gauge.tsx', 'PUT', edited(5));
    assert.equal(raw(await call('/prefabs/source/Gauge.tsx')), defaults['Gauge.tsx']);
    const rejected = call('/prefabs/source/Gauge.tsx', 'PUT', example + 'const broken = ; export default { name: "Gauge" };');
    const last = call('/prefabs/source/Other.ts', 'PUT', 'export default { name: "Other" };');
    assert.deepEqual((await Promise.all([first, rejected, last])).map(result => result.statusCode), [200, 400, 200]);
    assert.equal(await evaluate(raw(await call('/prefabs/compiled/Gauge.cjs'))).runValue(0), 5);
    assert.equal(evaluate(raw(await call('/prefabs/compiled/Other.cjs'))).default.name, 'Other');
});

test('invalid routes, compiled writes, empty input and colliding entries do not publish', async () => {
    const { service, call, writes } = fixture();
    await service.load();
    assert.equal((await call('/prefabs/compiled/Gauge.cjs', 'PUT', 'module.exports={}')).statusCode, 405);
    for (const body of [undefined, '']) assert.equal((await call('/prefabs/source/Gauge.tsx', 'PUT', body)).statusCode, 400);
    assert.equal((await call('/prefabs/source/Missing.ts')).statusCode, 404);
    assert.equal((await call('/prefabs/source/../Gauge.tsx', 'PUT', 'export default 1;')).statusCode, 404);
    assert.equal((await call('/prefabs/source/Gauge.ts', 'PUT', 'export default 1;')).statusCode, 400);
    assert.equal(writes(), 1);
    assert.throws(() => compilePrefab('Bad.tsx', '/* openui://Bad */\nconst broken = ; export default { name: "Bad" };'));
});

test('all helpers and CSS compile 1-to-1 and publish in one consistent map snapshot', async () => {
    const { service, call, writes } = fixture();
    await service.load();
    const source = `${example}import './card.css'; export { value } from './helper'; export default { name: 'Gauge' };`;
    for (const [name, value] of Object.entries({ 'helper.ts': 'export const value: number = 42;', 'card.css': '.card{color:red}', 'Gauge.tsx': source })) {
        assert.equal((await call(`/prefabs/source/${name}`, 'PUT', value)).statusCode, 200);
        assert.equal(raw(await call(`/prefabs/source/${name}`)), value);
    }
    const snapshot = json(await call('/prefabs/compiled'));
    assert.deepEqual(snapshot.files, [
        { source: 'Gauge.tsx', compiled: 'Gauge.cjs' }, { source: 'card.css', compiled: 'card.css' }, { source: 'helper.ts', compiled: 'helper.cjs' },
    ]);
    assert.match(snapshot.compiled['Gauge.cjs'], /require\(["']\.\/helper["']\)/);
    assert.match(snapshot.compiled['Gauge.cjs'], /require\(["']\.\/card\.css["']\)/);
    assert.equal(snapshot.compiled['card.css'], '.card{color:red}');
    assert.equal(raw(await call('/prefabs/compiled/helper.cjs')), snapshot.compiled['helper.cjs']);
    assert.equal(raw(await call('/prefabs/compiled/card.css')), snapshot.compiled['card.css']);
    assert.equal((await call('/prefabs/compiled/card.css')).headers['Content-Type'][0], 'text/css; charset=utf-8');
    assert.equal((await call('/prefabs/source/helper.tsx', 'PUT', 'export const value = 0;')).statusCode, 400);
    assert.equal(writes(), 4);
    assert.equal((await call('/prefabs/source/card.css', 'PUT', '')).statusCode, 200);
    assert.equal(raw(await call('/prefabs/compiled/card.css')), '');
});


test('accepted chart helpers keep the exact bundled Recharts dependency in one-to-one CJS', async () => {
    const { service, call } = fixture();
    await service.load();
    const source = 'export { BarChart, LineChart, PieChart } from "recharts";';
    assert.equal((await call('/prefabs/source/chart-view.ts', 'PUT', source)).statusCode, 200);
    assert.match(raw(await call('/prefabs/compiled/chart-view.cjs')), /require\("recharts"\)/);
    for (const name of ['recharts/umd', 'unbundled-chart', 'https://cdn.example/chart.js']) {
        assert.equal((await call('/prefabs/source/chart-view.ts', 'PUT', `export * from "${name}";`)).statusCode, 400);
    }
    assert.equal(raw(await call('/prefabs/source/chart-view.ts')), source);
});

test('agent development shares accepted compilation and preserves original source/provenance across edits and self-revert', async () => {
    const saved = new Map();
    const api = { storage: {
        async list(path) { return [...saved.keys()].filter(key => path ? key.startsWith(path + '/') : true).map(key => ({ name: path ? key.slice(path.length + 1) : key.split('/')[0] })); },
        async get(path) { if (!saved.has(path)) throw Error('missing'); return { json: async () => JSON.parse(saved.get(path)) }; },
        async put(path, value) { saved.set(path, value); },
    } };
    const service = createPrefabService(api, defaults);
    await service.load();
    const uri = 'https://example.org/issues/7';
    await service.develop('Gauge.tsx', edited(9), uri);
    await service.develop('Gauge.tsx', edited(10), uri + '#comment-next');
    let audit = JSON.parse(saved.get('agent-prefabs/Gauge.tsx.json'));
    assert.equal(audit['custom-ontology-before-agent'], defaults['Gauge.tsx']);
    assert.equal(audit['custom-agent-uri'], uri + '#comment-next');
    assert.equal(audit.pending, true);
    await assert.rejects(service.develop('Gauge.tsx', 'invalid', uri));
    assert.equal(service.source('Gauge.tsx'), edited(10));
    await service.develop('Gauge.tsx', defaults['Gauge.tsx'], uri);
    audit = JSON.parse(saved.get('agent-prefabs/Gauge.tsx.json'));
    assert.equal(audit.pending, false);
    assert.equal(audit['custom-ontology-before-agent'], '');
    await service.develop('new.css', '', uri);
    await service.develop('new.css', '.x{}', uri);
    assert.equal(JSON.parse(saved.get('agent-prefabs/new.css.json'))['custom-ontology-before-agent'], '__NEW__');
    await assert.rejects(service.develop('../outside.ts', '', uri));
    await assert.rejects(service.develop('Gauge.tsx', edited(1), ''));
});
