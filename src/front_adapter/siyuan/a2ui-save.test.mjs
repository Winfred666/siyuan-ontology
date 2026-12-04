import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const url = source => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
}).outputText).toString('base64');
const model = url(readFileSync(new URL('../../front/fcomponent/a2ui-model.ts', import.meta.url), 'utf8'));
const destination = url('export const chooseA2UINotebook = async () => { throw new Error("Unexpected notebook prompt"); };');
const { createA2UIAuthoring } = await import(url(readFileSync(new URL('./a2ui-save.ts', import.meta.url), 'utf8')
    .replace('"../../front/fcomponent/a2ui-model"', JSON.stringify(model)).replace('"./a2ui-destination"', JSON.stringify(destination))));
const id = '20261204000000-aaaaaaa', blockId = '20261204000000-bbbbbbb';
const payload = JSON.stringify([{ version: '1.0', createSurface: { surfaceId: 'main', components: [{ id: 'root', component: 'Text', text: 'new' }] } }]);

test('explicit native save updates only its versioned code block; invalid, conflicting and failed saves do not replace notes', async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const calls = [];
    let content = payload.replace('new', 'old');
    let markdown = '```json\n' + content + '\n```\n{: id="' + blockId + '" custom-owner="keep"}\n';
    let fail = false;
    globalThis.fetch = async (route, options) => {
        const body = JSON.parse(options.body);
        calls.push([route, body]);
        let data;
        if (route.endsWith('/sql')) data = [{ id: blockId, content, markdown }];
        else if (route.endsWith('getBlockIndex')) data = 1;
        else if (route.endsWith('getBlockKramdown')) data = { kramdown: markdown };
        else if (route.endsWith('updateBlock')) {
            assert.equal(body.id, blockId);
            if (fail) return Response.json({ code: -1, msg: 'Read only' });
            markdown = body.data;
            content = payload;
        } else assert.fail(route);
        return Response.json({ code: 0, data });
    };
    const authoring = createA2UIAuthoring();
    const target = await authoring.load(id);
    const saved = await authoring.save(payload, target);
    assert.equal(saved.payload, payload);
    assert.match(saved.markdown, /custom-owner="keep"/);
    assert.equal(calls.filter(([route]) => route.endsWith('updateBlock')).length, 1);
    await assert.rejects(authoring.save(payload, target), /changed/);
    const reads = calls.length;
    await assert.rejects(authoring.save('not A2UI', saved));
    assert.equal(calls.length, reads);
    fail = true;
    const before = markdown;
    await assert.rejects(authoring.save(payload, saved), /Read only/);
    assert.equal(markdown, before);
    assert.equal(calls.some(([route]) => /createDoc|remove|delete/.test(route)), false);
});

test('frame creation uses the containing native parent, reports the created target before later reads, and never prompts', async t => {
    const original = globalThis.fetch;
    t.after(() => { globalThis.fetch = original; });
    const calls = [];
    let created;
    globalThis.fetch = async (route, options) => {
        const body = JSON.parse(options.body);
        calls.push([route, body]);
        const data = route.endsWith('/sql') ? [{ box: 'notebook', hpath: '/Parent/Nested' }]
            : route.endsWith('createDocWithMd') ? id
                : route.endsWith('getChildBlocks') ? [{ id: blockId, type: 'c' }] : { kramdown: 'saved' };
        return Response.json({ code: 0, data });
    };
    const saved = await createA2UIAuthoring().save(payload, undefined, id, value => { created = value; });
    assert.equal(created, id);
    assert.equal(saved.blockId, blockId);
    const body = calls.find(([route]) => route.endsWith('createDocWithMd'))[1];
    assert.equal(body.notebook, 'notebook');
    assert.match(body.path, /^\/Parent\/Nested\/Draft-.*\.a2ui$/);
    assert.match(body.markdown, /```json/);
});
