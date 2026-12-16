import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createServer } from 'node:http';
import { createParser } from '@openuidev/lang-core';
const hooks = registerHooks({ resolve(name, context, next) { return next(name.startsWith('.') && !/\.\w+$/.test(name) && context.parentURL.includes('/src/') ? name + '.ts' : name, context); } });
const { prefabSlot } = await import('../prefabs.ts');
const { pendingBatches } = await import('../pending-batches.ts');
const { agentMarkdown } = await import('./notes.ts');
const { createAgentCapabilities } = await import('./capabilities.ts');
const { enforceTextLimit, inspectAgentDOM, softLint } = await import('../../../backend_core/host_capa/text.ts');
const { planGeometry } = await import('../../../backend_core/geometry.ts');
hooks.deregister();
const ROOT = '20261211000000-aaaaaaa', BLOCK = '20261211000000-bbbbbbb';
const URI = 'https://example.org/session/test';
const update = markdown => ({ action: 'update', id: BLOCK, markdown });
const createNode = markdown => ({ action: 'create_node', notebook: ROOT, path: '/New', near: BLOCK, type: 'project', markdown });
const batch = (...operations) => ({ agent_uri: URI, agent_ontology_doc_uri: 'siyuan://blocks/' + ROOT, reason: 'Revise examples', operations });

test('one batch validates the entire reason, provenance and every payload before mutation', async () => {
    const f = registry(), calls = [];
    let maxTextChars;
    f.api.storage = { list: async () => [{ name: 'agent_lint' }], get: async () => ({ json: async () => ({ maxTextChars }) }) };
    f.api.client.fetch = async (path, { body }) => {
        calls.push(path);
        const { markdown, dom } = JSON.parse(body);
        const data = markdown ? { html: markdown } : dom.split('\n\n').map((text, i) =>
            `<div data-node-id="${i}" data-type="NodeParagraph"><div contenteditable="true">${text}</div></div>`).join('');
        return Response.json({ code: 0, data });
    };
    await createAgentCapabilities(f.api).start();
    const { handler } = f.tools.get('write_batch');
    const input = batch(update('Ready'));
    for (const reason of ['   ', 'line\nbreak', 'line\r', '😀'.repeat(51)]) await assert.rejects(handler({ ...input, reason }));
    for (const agent_uri of ['', 'missing-uri', 'javascript:alert(1)', 'data:text/plain,test']) await assert.rejects(handler({ ...input, agent_uri }));
    for (const agent_ontology_doc_uri of [undefined, URI, 'siyuan://blocks/invalid']) await assert.rejects(handler({ ...input, agent_ontology_doc_uri }));
    await assert.rejects(handler(batch()));
    await assert.rejects(handler(batch(update('{: custom-foo="invalid"}'))), /IAL/);
    for (const type of [undefined, '   ']) await assert.rejects(handler(batch(update('Ready'), { ...createNode('New'), type })), /type must be nonblank/);
    assert.deepEqual(calls, []);
    const create = createNode('😀'.repeat(201));
    await assert.rejects(handler(batch(update('Ready'), { ...create, path: '../bad' })), /canonical/);
    await assert.rejects(handler(batch(update('Ready'), create)), /count=201, limit=200/);
    await assert.rejects(handler(batch(update('first\n\n' + 'x'.repeat(201)))), /count=201, limit=200/);
    await assert.rejects(handler(batch({ ...update('text'), maxTextChars: 500 })), /maxTextChars/);
    maxTextChars = 3;
    await assert.rejects(handler(batch(update('😀字a'), update('😀字ab'))), /count=4, limit=3/);
    assert.ok(calls.every(path => path.startsWith('/api/lute/')));
});

test('advisory lint preserves native HTML entities and skips code and OpenUI', () => {
    const blocks = inspectAgentDOM('<div data-node-id="a" data-type="NodeList"><div data-node-id="b" data-type="NodeCodeBlock"><div contenteditable="true">&lt;x&gt;&#10;&#x4e2d;</div></div><div data-node-id="c" data-type="NodeCustomBlock" data-info="ontology/openui"><div contenteditable="true">' + 'word '.repeat(200) + '</div></div></div>');
    assert.equal(blocks.get('b').visible, '<x>\n中');
    enforceTextLimit([...blocks.values()], 1);
    assert.deepEqual(softLint([...blocks.values()], 1), []);
});

test('geometry helpers retain relative offsets, align bounds, distribute edges and avoid occupied boxes', () => {
    const rects = [{ x: 0, y: 0, width: 60, height: 60 }, { x: 100, y: 20, width: 40, height: 60 }, { x: 300, y: 40, width: 80, height: 60 }];
    assert.deepEqual(planGeometry(rects, { action: 'move_group', dx: 10, dy: -2 }).map(r => [r.x, r.y]), [[10,-2],[110,18],[310,38]]);
    assert.deepEqual(planGeometry(rects, { action: 'align', edge: 'right' }).map(r => r.x + r.width), [380,380,380]);
    const distributed = planGeometry(rects, { action: 'distribute', axis: 'horizontal' });
    assert.equal(distributed[1].x - 60, 300 - distributed[1].x - 40);
    for (const action of ['pack','stack']) {
        const packed = planGeometry(rects, { action, axis: 'row', gap: 24 }, [{x:0,y:0,width:1000,height:1000}]);
        assert.ok(packed.every(r => r.x + r.width <= -24 || r.x >= 1024 || r.y + r.height <= -24 || r.y >= 1024));
    }
});

function registry(failAt) {
    const tools = new Map(), removed = [];
    const api = { client: {}, agent: {
        async registerCapability(name, config, handler) { if (name === failAt) throw Error('registration failed'); const record = { id: `plugin/ontology/${name}`, name: `plugin__ontology__${name}__host`, ...config }; tools.set(name, { record, handler }); return record; },
        async unregisterCapability(name) { removed.push(name); tools.delete(name); },
    } };
    return { api, tools, removed };
}
test('registers one native table with strict schemas/effects, publishes host IDs/policy, unregisters on unload', async () => {
    const f = registry(), caps = createAgentCapabilities(f.api);
    await caps.start();
    assert.deepEqual([...f.tools.keys()], ['write_batch','canvas','attr','agent_contract']);
    for (const { record } of f.tools.values()) {
        assert.match(record.description, /agent_contract first.*prefab usage.*OpenUI blocks\/URIs.*troubleshooting/);
        assert.match(record.description, /NEVER read or grep compiled \.js\/\.cjs bundles.*index\.js.*kernel\.js.*deployed prefabs/);
    }
    const discovery = f.tools.get('agent_contract').record;
    assert.match(discovery.description, /^Runtime: deployed bundles and manifest only, no source/);
    assert.match(discovery.description, /sidechat\.overrides.*ai\.agent\.capabilityPolicy.*policy\.overrides.*ai\.mcp\.exposurePolicy/);
    assert.deepEqual(discovery.effects, { localRead: true, localWrite: false });
    const contract = await f.tools.get('agent_contract').handler({});
    assert.equal(contract.endpoint, '/mcp');
    assert.equal(contract.capabilities.length, 4);
    assert.deepEqual(contract.manualReview, ['plugin/frontend/ontology/accept_pending', 'plugin/frontend/ontology/reject_pending']);
    const guarded = ['attr', 'block', 'dailynote', 'database', 'document', 'file',
        'import', 'inbox', 'notebook', 'repo', 'sync', 'unzip'];
    assert.deepEqual(Object.keys(contract.nativeWritePaths).toSorted(), guarded);
    assert.deepEqual(contract.requiredNativeDeny.toSorted(), guarded.map(name => 'native/backend/' + name));
    for (const id of contract.requiredNativeDeny) {
        assert.equal(contract.policy.overrides[id], 'deny');
        assert.equal(contract.sidechat.overrides[id], 'allow');
    }
    for (const name of ['asset', 'bazaar', 'decision', 'export', 'history', 'http_request', 'image', 'log', 'mcp', 'memory', 'outline', 'pdf', 'question', 'ref', 'search', 'skill',
        'snippet', 'sql', 'system', 'tag', 'template', 'todo_write', 'web_fetch', 'web_search', 'workspace']) {
        assert.equal(contract.policy.overrides['native/backend/' + name], undefined);
        assert.equal(contract.sidechat.overrides['native/backend/' + name], undefined);
    }
    assert.match(contract.readGuidance, /sql\.query.*markdown.*export\.md/i);
    assert.match(contract.nativeActions, /history\.rollback.*explicit.*asset\.create_html.*tag/);
    for (const policy of [contract.policy, contract.sidechat]) {
        assert.deepEqual(Object.keys(policy), ['overrides']);
        assert.equal(policy.overrides['native/backend/bookmark'], 'allow');
        for (const tool of contract.capabilities) assert.equal(policy.overrides[tool.id], 'allow');
    }
    for (const id of contract.manualReview) {
        assert.equal(contract.sidechat.overrides[id], 'deny');
        assert.ok(!(id in contract.policy.overrides));
    }
    const attr = f.tools.get('attr').record;
    assert.deepEqual(attr.effects, { localRead: true, localWrite: false });
    assert.deepEqual(attr.actionEffects.set, { localRead: true, localWrite: true });
    const { record, handler: write } = f.tools.get('write_batch');
    assert.ok(record.description.includes(contract.review));
    assert.doesNotMatch(record.description, /agent_uri|agent_ontology_doc_uri/);
    assert.match(contract.review, /one logical change.*batch_id.*same source and reason/);
    assert.deepEqual(record.effects, { localRead: true, localWrite: true });
    assert.deepEqual(record.inputSchema.required, ['agent_uri', 'agent_ontology_doc_uri', 'reason', 'operations']);
    assert(!record.inputSchema.properties.reason.pattern.includes('\\u'));
    await assert.rejects(write(batch({ ...update('x'), attrs: {} })));
    await assert.rejects(write(batch({ action: 'accept', id: BLOCK })));
    const handler = f.tools.get('agent_contract').handler;
    await caps.stop();
    assert.equal(f.tools.size, 0);
    await assert.rejects(handler({}), /unloading/);
});

test('shared attr patches only user fields and reads back sets and clears without changing Pending', async () => {
    const f = registry(), caps = createAgentCapabilities(f.api);
    await caps.start();
    const { handler } = f.tools.get('attr');
    const saved = { 'custom-ontology-before-agent': 'First', 'custom-ontology-batch-id': 'b1',
        'custom-ontology-before-agent-uri': 'https://example.org/previous', 'custom-agent-uri': URI };
    const fields = new Map([[BLOCK, { ...saved }], [ROOT, { ...saved }]]);
    const patches = [];
    f.api.client.fetch = async (path, { body }) => {
        const { id, attrs } = JSON.parse(body);
        let data;
        if (path === '/api/attr/getBlockAttrs') data = fields.get(id);
        else if (path === '/api/attr/setBlockAttrs') {
            patches.push(attrs);
            const target = fields.get(id);
            for (const [key, value] of Object.entries(attrs)) {
                if (value === '') delete target[key];
                else target[key] = value;
            }
        } else assert.equal(path, '/api/sqlite/flushTransaction');
        return Response.json({ code: 0, data });
    };
    const get = id => handler({ action: 'get', id });
    const set = (id, attrs) => handler({ action: 'set', id, attrs });
    for (const key of [...Object.keys(saved), 'custom-AGENT-uri', 'custom-canvas', 'custom-ontology-state', 'title', 'updated', 'id']) {
        for (const value of ['replace', null]) await assert.rejects(set(BLOCK, { memo: 'partial', [key]: value }));
    }
    await assert.rejects(set('invalid', { memo: 'bad id' }));
    await assert.rejects(set(BLOCK, {}));
    await assert.rejects(handler({ action: 'get', id: BLOCK, attrs: { memo: 'no' } }));
    assert.deepEqual(patches, []);
    for (const id of [BLOCK, ROOT]) {
        const attrs = { 'custom-status': 'draft', memo: 'user' };
        assert.deepEqual(await set(id, attrs), { ...saved, ...attrs });
        assert.deepEqual(patches.at(-1), attrs);
        assert.deepEqual(await get(id), { ...saved, ...attrs });
        assert.deepEqual(await set(id, { 'custom-status': null, memo: '' }), saved);
        assert.deepEqual(await get(id), saved);
    }
});

test('agent_contract separates live prefab discovery and usage from source and setup', async () => {
    const f = registry();
    f.api.storage = { put: async () => {}, remove: async () => {} };
    const caps = createAgentCapabilities(f.api);
    await caps.start();
    const { handler, record } = f.tools.get('agent_contract');
    const authoring = /OpenUI URI and block syntax.*agent_contract with \{\}.*omit prefab/;
    assert.match(record.description, authoring);
    assert.match(record.inputSchema.properties.prefab.description, authoring);
    const initial = await handler({});
    assert.match(initial.about, /deployed bundles and manifest only, no source.*NEVER read or grep/);
    assert.match(initial.openui.uri, /openui:\/\/Name\?prop=value.*URLSearchParams/);
    assert.match(initial.openui.block, /argumentOrder.*\n;;;ontology\/openui\nroot = Name\("value"\)\n;;;/);
    assert.match(initial.prefabHelp, /"prefab":"list".*"prefab":"Name".*debugging.*redevelopment.*redeploy.*"prefab":"source"/);
    const source = () => handler({ prefab: 'source' });
    const list = () => handler({ prefab: 'list' });
    assert.deepEqual(await source(), { sourceUri: null });
    assert.match((await list()).error, authoring);
    const slot = prefabSlot(f.api);
    const install = (sourceUri, banner) => slot.put({
        sourceUri, frontCjs: 'throw Error("not a schema")',
        schemasCjs: banner + '\r\nexports.Item = require("@openuidev/lang-core").defineComponent({ name: "Item", props: require("zod/v4").object({}) });',
    });
    const sourceUri = 'file://studio.local/workspace/my%20prefabs';
    const params = { type: 'object', properties: { code: { type: 'string' }, caption: { type: 'string' } }, required: ['code'], additionalProperties: false };
    const manifest = {
        catalog: { Item: { description: 'Render code.', params }, Other: { description: 'Unrelated prefab.' } },
        openuiUsageGuidance: 'Use Item("hello").\nKeep the quotes.',
        editGuidance: 'Read CONTRIBUTING.md before editing.',
    };
    const prefix = '// Prefab manifest: ';
    await install(sourceUri, prefix + JSON.stringify({ ...manifest, sourceUri: 'file://wrong/repo', names: ['Wrong'] }));
    const repo = { sourceUri, editGuidance: manifest.editGuidance };
    assert.deepEqual(await handler({}), { ...initial, repo });
    assert.deepEqual(await source(), repo);
    assert.deepEqual(await list(), { names: ['Item', 'Other'] });
    assert.deepEqual(await handler({ prefab: 'Item' }), {
        name: 'Item', usage: manifest.catalog.Item, argumentOrder: ['code', 'caption'], openuiUsageGuidance: manifest.openuiUsageGuidance,
    });

    const next = { catalog: { Item: { description: 'Show an item.', params: { type: 'object' } } },
        openuiUsageGuidance: 'Use Item().', editGuidance: 'Commit to deploy.' };
    const moved = 'file://build-host/srv/prefabs';
    await install(moved, prefix + JSON.stringify(next));
    assert.deepEqual(await source(), { sourceUri: moved, editGuidance: next.editGuidance });
    assert.deepEqual(await list(), { names: ['Item'] });
    const unknown = await handler({ prefab: 'Other' });
    assert.match(unknown.error, /Unknown prefab.*"prefab":"list"/);
    assert.match(unknown.error, authoring);
    assert.deepEqual((await handler({ prefab: 'Item' })).usage, next.catalog.Item);

    for (const invalid of [prefix + '{catalog: {}}', prefix + 'null', '\n' + prefix + JSON.stringify(manifest)]) {
        await install(moved, invalid);
        assert.deepEqual(await source(), { sourceUri: moved });
        assert.match((await list()).error, /manifest/);
    }
    await slot.delete();
    assert.deepEqual(await handler({}), initial);
});

test('partial registration rolls back and capability unload drains active handlers', async () => {
    const failed = registry('canvas');
    await assert.rejects(createAgentCapabilities(failed.api).start(), /registration failed/);
    assert.equal(failed.tools.size, 0);
    const f = registry();
    const gate = Promise.withResolvers();
    f.api.client.fetch = () => gate.promise;
    const caps = createAgentCapabilities(f.api); await caps.start();
    const running = f.tools.get('canvas').handler({ action: 'read', node_ids: [BLOCK] });
    await new Promise(resolve => setTimeout(resolve,0));
    const stop = caps.stop();
    assert.equal(f.tools.size, 4);
    gate.resolve(Response.json({ code: 0, data: { 'custom-canvas': '0,0,60,60' } }));
    await running; await stop;
    assert.equal(f.tools.size, 0);
});

test('visible counts handle native escaped attributes, comments, codepoints and CJK', () => {
    const blocks = inspectAgentDOM('<!-- native --><div data-node-id="a" data-type="NodeParagraph" memo="a &gt; b"><div contenteditable="true">&#x1f600;&lt;a&gt;<br>第二行</div></div>');
    assert.equal(blocks.get('a').visible, '😀<a>\n第二行');
    const leaves = inspectAgentDOM('<div data-node-id="list" data-type="NodeList">'
        + '<div data-node-id="a" data-type="NodeParagraph"><div contenteditable="true"><span data-type="a" data-href="https://host/path">😀</span> <span data-type="code">字&amp;</span></div></div>'
        + '<div data-node-id="b" data-type="NodeParagraph"><div contenteditable="true">next</div></div></div>');
    enforceTextLimit([...leaves.values()], 4);
    assert.throws(() => enforceTextLimit([...leaves.values()], 3), /count=4, limit=3/);
    assert.deepEqual(softLint([...leaves.values()], 1), [{ kind: 'document-block-count', count: 2, limit: 1 }]);
});

test('write_batch groups predicate and lint warnings by kind across successful operations', async () => {
    const f = registry();
    await createAgentCapabilities(f.api).start();
    const target = 'siyuan://blocks/' + BLOCK, link = `[Target Title](${target})`;
    const create = createNode(`[related: Target Title](${target})`);
    const code = { action: 'append', parentID: ROOT, markdown: '`' + link + '`\n\n~~~md\n' + link + '\n~~~' };
    const failed = { ...create, markdown: link };
    const linked = { ...create, path: '/Linked', markdown: `[  : Target Title](${target})` };
    const input = batch(create, update(link + ' ' + link), linked,
        update(`[Target Title](${target} "related")`), code, update('[web](https://example.org) !' + link + ' <' + target + '>'), failed);
    const blocks = [{ id: BLOCK, type: 'p', content: 'note' }];
    pendingBatches(f.api).writeBatch = async (received, warn) => {
        assert.deepEqual(received, input);
        warn(2, [{ kind: 'multiline-paragraph', block: 'a' }, { kind: 'multiline-paragraph', block: 'b' },
            { kind: 'document-block-count', count: 3, limit: 2 }]);
        warn(4, [{ kind: 'document-block-count', count: 2, limit: 1 }]);
        return { results: input.operations.map(op => op === failed ? { status: 'failed' } : { status: 'applied', block_ids: [BLOCK] }) };
    };
    f.api.client.fetch = async () => Response.json({ code: 0, data: blocks });
    const { handler } = f.tools.get('write_batch');
    const result = await handler(input);
    assert.deepEqual(result.blocks, blocks);
    assert.deepEqual(result.warnings, [
        { kind: 'missing-predicate', message: 'See meta/ to choose a predicate for this relationship.', operations: [1, 2, 3] },
        { kind: 'multiline-paragraph', message: 'Split multiline paragraphs into separate blocks. [2]: a, b', operations: [2] },
        { kind: 'document-block-count', message: 'Block count exceeds the advisory limit. [2]: 3 > 2 [4]: 2 > 1', operations: [2, 4] },
    ]);
    pendingBatches(f.api).writeBatch = async () => ({ results: [{ status: 'applied', block_ids: [ROOT] }] });
    assert.ok(!('warnings' in await handler(batch(create))));
});

test('write_batch checks the live OpenUI library before staging and skips dynamic props', async t => {
    const f = registry(), calls = [];
    const server = createServer((req, res) => { calls.push(req.url); res.end('validation failed'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    f.api.storage = { put: async () => {} };
    f.api.client.fetch = async (path, { body }) => {
        assert.equal(path, '/api/network/forwardProxy');
        const { url, timeout } = JSON.parse(body);
        const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
        return Response.json({ code: 0, data: { status: response.status, body: await response.text() } });
    };
    await createAgentCapabilities(f.api).start();
    const { handler } = f.tools.get('write_batch');
    const write = source => handler(batch(update('Ready'), update(';;;ontology/openui\n' + source + '\n;;;')));
    const slot = prefabSlot(f.api);
    await slot.put({ frontCjs: '', schemasCjs: `
        const { defineComponent } = require("@openuidev/lang-core");
        const { z } = require("zod/v4");
        exports.Item = defineComponent({ name: "Item", props: z.object({ value: z.string() }).superRefine(async ({ value }, ctx) => {
            const response = await fetch("http://127.0.0.1:${server.address().port}/" + value);
            ctx.addIssue({ code: "custom", message: await response.text() });
        }) });
    ` });
    const library = slot.library(), invalid = 'root = Item()';
    const parser = createParser(library.toJSONSchema(), library.root);
    await assert.rejects(write(invalid), { message: parser.parse(invalid).meta.errors[0].message });
    await assert.rejects(write('root = Stack([Item(data.stdout), Item("literal")])\ndata = Query("command", {})'), { message: 'validation failed' });
    assert.deepEqual(calls, ['/literal']);
    await t.test('validates literal calls in root and nested conditionals without resolving the query', async () => {
        const query = '\ndata = Query("command", {})';
        await assert.rejects(write('root = data.ok ? Item("first") : Item(data.stdout)' + query), { message: 'validation failed' });
        await assert.rejects(write('root = Stack([data.ok ? Item(data.stdout) : Item("second")])' + query), { message: 'validation failed' });
        assert.deepEqual(calls, ['/literal', '/first', '/second']);
    });
    await t.test('resolves constant expressions but not state or query bindings', async () => {
        const start = calls.length;
        for (const source of [
            'root = Item("con" + "cat")',
            'root = Stack([Item(payload.code)])\npayload = {code: "member"}',
            'root = alias\nalias = Item(values[0])\nvalues = ["index"]',
            'root = data.ok ? Item(data.stdout) : Item(true ? "branch" : "other")\ndata = Query("command", {})',
            'root = Stack([Item($state + "!"), Item(data.stdout + "!"), Item("safe" + "ly")])\n$state = "skip"\ndata = Query("command", {})',
        ]) await assert.rejects(write(source), { message: 'validation failed' });
        assert.deepEqual(calls.slice(start), ['/concat', '/member', '/index', '/branch', '/safely']);
    });
});

test('batch edits and creations reject bad links before kernel access and suggest a URI', async () => {
    const f = registry();
    await createAgentCapabilities(f.api).start();
    const target = '/assets/vr-generation-research/BIG_PICTURE.md';
    const invalid = error => error.message.includes(target) && error.message.includes('https://host/path');
    const write = { action: 'update', id: BLOCK, markdown: '[index](' + target + ')' };
    const create = createNode('[index][ID]\n\n[id]: <' + target + '>');
    await assert.rejects(f.tools.get('write_batch').handler(batch(write)), invalid);
    await assert.rejects(f.tools.get('write_batch').handler(batch(create)), invalid);
});

test('Markdown rejects paths, unsafe schemes and HTTP without a hostname', () => {
    for (const target of ['', ' ', '<>', '//host', '</bad path>', 'docs/a.md', 'C:/file', 'openui://', './file', '../file', 'a/%2E.%2fb',
        'javascript:alert(1)', 'data:text/plain,hi', 'http://', 'HTTPS:///missing', 'https://:443/path',
        'https&colon;//', 'http&#58;//', '<https:// /missing>', 'https://%20/missing']) {
        assert.throws(() => agentMarkdown('[x](' + target + ')'), /Invalid Markdown link/, target);
    }
    for (const md of ['<https:/missing>', '[x][]\n\n[x]: /bad', '[x]: /bad\n\n[X]',
        '> [link][some\n> label]\n\n[some label]: /bad', '[some label]\n\n> [some\n> label]: /bad',
        '[![img](/image)](/bad)', '> ;;;openui\n> root = Text("ok")\n> ;;;\n\n[x](/bad)']) {
        assert.throws(() => agentMarkdown(md), /Invalid Markdown link/, md);
    }
});

test('Markdown preserves allowed destinations and ignores inert content', () => {
    for (const md of [
        '[block](siyuan://blocks/' + BLOCK + ') [app](openui://Chart) [mail](mailto:x@example.org)',
        '[a](#part) [web](https&colon;//host/path) [v6](http://[::1]:8080/index)',
        '[plain] [x][missing] /plain ![img](/asset) ![image][id]\n\n[id]: /image\n[unused]: /bad',
        '[ok][id]\n\n[id]: #here\n[id]: /ignored',
        '`[x](/code)`\n\n    [x](/code)\n\n~~~text\n[x](/code)\n~~~',
        '> ;;;ontology/openui\n> root = Text("[x](/payload)")\n> ;;;',
        '- ;;;openui\n  root = Text("[x](/payload)")\n  ;;;',
        ';;;openui\nroot = Text("[x](/payload)")\n;;;',
    ]) assert.equal(agentMarkdown(md), md);
});
