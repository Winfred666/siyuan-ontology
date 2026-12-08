import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const hooks = registerHooks({ resolve(name, context, next) {
    return next(name.startsWith('.') && !/\.\w+$/.test(name) ? name + '.ts' : name, context);
} });
const { createPrefabService } = await import('./prefab-service.ts');
const { createPrefabCompiler } = await import('./prefab-compiler.ts');
hooks.deregister();

const defaults = {
    'Card.tsx': `import type { Missing } from '../contracts/test';
import { value } from './helper';
import './card.scss';
import { OpenUIEnvironment } from '../frontend_core/fcomponent/openui-environment';
export const compact: boolean = true;
export const css = '.custom{display:flex}';
export async function runValue(input: number): Promise<number> { return input + value; }
export default { name: 'Card', component: () => <div>{value}</div>, context: OpenUIEnvironment };`,
    'helper.ts': 'export const value: number = 7;',
};
const tooling = { shared: {}, styles: { 'src/frontend_prefabs/card.scss': '.card{color:red}' }, vendorCode: '', vendors: [] };

function evaluate(source) {
    const module = { exports: {} };
    new Function('require', 'module', 'exports', source)(name => {
        if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }) };
        if (name === './openui-environment') return { OpenUIEnvironment: 'shared-context' };
        throw new Error(`Unexpected external: ${name}`);
    }, module, module.exports);
    return module.exports;
}

function fixture() {
    let saved;
    let fail = false;
    let writes = 0;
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
    const service = createPrefabService(api, defaults, tooling);
    const call = (path, method = 'GET', source) => service.handle({ context: { path },
        request: { method, body: { data: source === undefined ? null : { text: async () => source } } } });
    return { api, service, call, fail: () => { fail = true; }, writes: () => writes };
}
const json = response => response.body.data.data;
const raw = response => response.body.raw.data;

test('list and raw source/CJS share one runtime compiler, preserve exports, helpers, JSX, aliases and CSS', async () => {
    const { service, call, writes } = fixture();
    await service.load();
    assert.equal(writes(), 0);
    assert.deepEqual(json(await call('/prefabs')), { files: [
        { source: 'Card.tsx', compiled: 'Card.cjs' }, { source: 'helper.ts', compiled: null },
    ] });
    assert.equal(raw(await call('/prefabs/source/Card.tsx')), defaults['Card.tsx']);
    const response = await call('/prefabs/compiled/Card.cjs');
    assert.equal(response.headers['Cache-Control'][0], 'no-store');
    const module = evaluate(raw(response));
    assert.equal(module.default.name, 'Card');
    assert.equal(module.compact, true);
    assert.deepEqual(module.default.component(), { type: 'div', props: { children: 7 } });
    assert.equal(await module.runValue(4), 11);
    assert.equal(module.default.context, 'shared-context');
    assert.equal(module.css, '.custom{display:flex}\n.card{color:red}');
    assert.equal((await call('/prefabs/compiled/helper.cjs')).statusCode, 400);
});

test('PUT publishes source and affected CJS together and reload uses runtime edits instead of newer factory defaults', async () => {
    const { api, service, call, writes } = fixture();
    await service.load();
    const result = await call('/prefabs/source/helper.ts', 'PUT', 'export const value: number = 29;');
    assert.equal(result.statusCode, 200);
    assert.deepEqual(json(result), { source: 'helper.ts', compiled: null });
    assert.equal(writes(), 1);
    assert.equal(raw(await call('/prefabs/source/helper.ts')), 'export const value: number = 29;');
    assert.equal(await evaluate(raw(await call('/prefabs/compiled/Card.cjs'))).runValue(1), 30);
    const restarted = createPrefabService(api, { 'Factory.ts': 'export default 9;' }, tooling);
    await restarted.load();
    const restored = await restarted.handle({ context: { path: '/prefabs/compiled/Card.cjs' }, request: { method: 'GET' } });
    assert.equal(await evaluate(raw(restored)).runValue(1), 30);
    assert.equal(writes(), 1);
});

test('syntax, lint, import resolution and storage failures keep the last accepted source/artifact pair', async () => {
    const { api, service, call, fail } = fixture();
    await service.load();
    assert.equal((await call('/prefabs/source/helper.ts', 'PUT', 'export const value = 13;')).statusCode, 200);
    const before = raw(await call('/prefabs/compiled/Card.cjs'));
    for (const source of [
        'export const value: = ;',
        'export const value = await Promise.resolve(2);',
        'import native from "siyuan"; export const value = native;',
        'void window.siyuan; export const value = 2;',
        'import { missing } from "./missing"; export const value = missing;',
    ]) {
        assert.equal((await call('/prefabs/source/helper.ts', 'PUT', source)).statusCode, 400, source);
        assert.equal(raw(await call('/prefabs/source/helper.ts')), 'export const value = 13;');
        assert.equal(raw(await call('/prefabs/compiled/Card.cjs')), before);
    }
    fail();
    assert.equal((await call('/prefabs/source/helper.ts', 'PUT', 'export const value = 99;')).statusCode, 400);
    assert.equal(raw(await call('/prefabs/compiled/Card.cjs')), before);
    const restarted = createPrefabService(api, defaults, tooling);
    await restarted.load();
    const result = await restarted.handle({ context: { path: '/prefabs/compiled/Card.cjs' }, request: { method: 'GET' } });
    assert.equal(raw(result), before);
});

test('concurrent writes serialize, readers see accepted pairs, and a rejected write does not poison the queue', async () => {
    const { service, call } = fixture();
    await service.load();
    const previous = raw(await call('/prefabs/source/helper.ts'));
    const first = call('/prefabs/source/helper.ts', 'PUT', 'export const value = 5;');
    assert.equal(raw(await call('/prefabs/source/helper.ts')), previous);
    const rejected = call('/prefabs/source/helper.ts', 'PUT', 'export const value = ;');
    const last = call('/prefabs/source/Other.ts', 'PUT', 'export default { name: "Other" };');
    assert.deepEqual((await Promise.all([first, rejected, last])).map(result => result.statusCode), [200, 400, 200]);
    assert.equal(raw(await call('/prefabs/source/helper.ts')), 'export const value = 5;');
    assert.equal(evaluate(raw(await call('/prefabs/compiled/Other.cjs'))).default.name, 'Other');
});

test('route rejects nested paths, compiled writes and missing bodies without publication', async () => {
    const { service, call, writes } = fixture();
    await service.load();
    for (const path of ['/prefabs/source/../Card.tsx', '/prefabs/source/Card.js', '/prefabs/source/Card.d.ts', '/prefabs/compiled/../Card.cjs']) {
        assert.ok((await call(path, 'PUT', 'export default 1;')).statusCode >= 400, path);
    }
    assert.equal((await call('/prefabs/compiled/Card.cjs', 'PUT', 'module.exports={}')).statusCode, 405);
    assert.equal((await call('/prefabs/source/Card.tsx', 'PUT')).statusCode, 400);
    assert.equal((await call('/prefabs/source/Missing.ts')).statusCode, 404);
    assert.equal(writes(), 0);
});

test('CJS resolves built vendor modules while keeping shared singleton dependencies external', () => {
    const compile = createPrefabCompiler({ ...tooling, vendors: ['lucide-react'],
        vendorCode: 'exports["lucide-react"] = { Arrow: 42 };' });
    const compiled = compile({ 'Icon.ts': 'export { Arrow as default } from "lucide-react";' });
    assert.equal(evaluate(compiled['Icon.cjs']).default, 42);
});

test('duplicate TS/TSX entry basenames cannot overwrite another accepted CJS artifact', async () => {
    const { service, call } = fixture();
    await service.load();
    assert.equal((await call('/prefabs/source/Card.ts', 'PUT', 'export default { name: "Duplicate" };')).statusCode, 400);
    assert.equal((await call('/prefabs/source/Card.ts')).statusCode, 404);
    assert.equal(evaluate(raw(await call('/prefabs/compiled/Card.cjs'))).default.name, 'Card');
});
