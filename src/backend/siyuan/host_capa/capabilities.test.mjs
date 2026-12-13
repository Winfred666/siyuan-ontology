import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
const hooks = registerHooks({ resolve(name, context, next) { return next(name.startsWith('.') && !/\.\w+$/.test(name) ? name + '.ts' : name, context); } });
const { agentMarkdown, createAgentNotes, BEFORE_AGENT, AGENT_URI } = await import('./notes.ts');
const { createAgentCapabilities } = await import('./capabilities.ts');
const { enforceTextLimit, inspectAgentDOM, softLint } = await import('../../../backend_core/host_capa/text.ts');
const { planGeometry } = await import('../../../backend_core/geometry.ts');
hooks.deregister();
const ROOT = '20261211000000-aaaaaaa', BLOCK = '20261211000000-bbbbbbb', NEW = '20261211000000-ccccccc';
const URI = 'https://example.org/session/test';
const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
function fixture() {
    const blocks = new Map([[BLOCK, { text: 'Original & human', attrs: { bookmark: 'human', memo: 'keep\nme', 'custom-canvas': '0,0,60,60' } }]]);
    const calls = [];
    const storage = {
        list: async () => storage.settings ? [{ name: 'agent_lint' }] : [],
        async get(key) { assert.equal(key, 'agent_lint'); return { json: async () => storage.settings }; },
    };
    let fail = false, failStamp = false;
    async function request(path, data) {
        calls.push({ path, data });
        const block = blocks.get(data.id);
        if (path === '/api/lute/md2html') return { html: data.markdown };
        if (path === '/api/lute/html2BlockDOM') return data.dom.split('\n\n').map((text, i) =>
            `<div data-node-id="${i}" data-type="NodeParagraph"><div contenteditable="true">${escape(text)}</div></div>`).join('');
        if (path.endsWith('/flushTransaction')) return;
        if (path.endsWith('/getBlockInfo')) return { rootID: ROOT };
        if (path.endsWith('/getBlockDOM')) return { dom: [...blocks].filter(([id]) => data.id === ROOT || data.id === id).map(([id, b]) => `<div data-node-id="${id}" data-type="NodeParagraph"><div contenteditable="true">${escape(b.text)}</div><div contenteditable="false">ignored</div></div>`).join('') };
        if (path.endsWith('/getBlockAttrs')) { if (!block) throw Error('missing'); return { ...block.attrs }; }
        if (path.endsWith('/setBlockAttrs')) { if (failStamp) throw Error('audit unavailable'); Object.assign(block.attrs, Object.fromEntries(Object.entries(data.attrs).map(([k,v]) => [k,v.replace(/_esc_newline_/g,'\n')]))); return; }
        if (path.endsWith('/updateBlock')) { if (fail) throw Error('native write failed'); block.text = data.data; block.attrs = {}; return; }
        if (/\/(append|prepend|insert)Block$/.test(path)) { blocks.set(NEW, { text: data.data, attrs: {} }); return; }
        if (path.endsWith('/deleteBlock')) { blocks.delete(data.id); return; }
        throw Error(path);
    }
    return { blocks, calls, notes: createAgentNotes(request, storage), storage, request, setFail: value => { fail = value; }, setFailStamp: value => { failStamp = value; } };
}

test('first visible baseline survives repeat edits, human attrs and staged deletion; self revert clears Pending', async () => {
    const f = fixture();
    const write = (action, markdown, agent_uri = URI) => f.notes.write({ action, id: BLOCK, markdown, agent_uri });
    await write('update', 'First');
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], 'Original & human');
    assert.equal(f.blocks.get(BLOCK).attrs.bookmark, 'human');
    assert.equal(f.blocks.get(BLOCK).attrs.memo, 'keep\nme');
    f.blocks.get(BLOCK).attrs.memo = 'human latest';
    await write('update', 'Second', URI + '#comment-next');
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], 'Original & human');
    assert.equal(f.blocks.get(BLOCK).attrs.memo, 'human latest');
    const deleted = await write('delete');
    assert.equal(deleted.staging[BLOCK], '__DELETE__');
    assert.equal(f.blocks.get(BLOCK).text, '');
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], 'Original & human');
    await write('update', 'Original & human');
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], '');
    assert.equal(f.blocks.get(BLOCK).attrs[AGENT_URI], URI);
});

test('NEW edits retain NEW and deleting an unaccepted NEW removes it without a false Pending row', async () => {
    const f = fixture();
    await f.notes.write({ action: 'append', id: ROOT, markdown: 'Created', agent_uri: URI });
    assert.equal(f.blocks.get(NEW).attrs[BEFORE_AGENT], '__NEW__');
    await f.notes.write({ action: 'update', id: NEW, markdown: 'Edited', agent_uri: URI });
    assert.equal(f.blocks.get(NEW).attrs[BEFORE_AGENT], '__NEW__');
    const result = await f.notes.write({ action: 'delete', id: NEW, agent_uri: URI });
    assert.deepEqual(result.deleted, [NEW]);
    assert.equal(f.blocks.has(NEW), false);
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], undefined);
});

test('invalid provenance/metadata injection/container replacement and failed pre-audit cannot write content', async () => {
    const f = fixture();
    for (const agent_uri of ['', 'missing-uri', 'javascript:alert(1)', 'data:text/plain,test']) {
        await assert.rejects(f.notes.write({ action: 'update', id: BLOCK, markdown: 'bad', agent_uri }));
    }
    await assert.rejects(f.notes.write({ action: 'update', id: BLOCK, markdown: '{: custom-ontology-before-agent="__NEW__"}', agent_uri: URI }));
    await assert.rejects(f.notes.write({ action: 'delete', id: ROOT, agent_uri: URI }), /leaf/);
    f.setFailStamp(true);
    await assert.rejects(f.notes.write({ action: 'update', id: BLOCK, markdown: 'bad', agent_uri: URI }), /audit/);
    assert.equal(f.blocks.get(BLOCK).text, 'Original & human');
    assert.equal(f.calls.some(c => c.path.endsWith('/updateBlock')), false);
});

test('native failure removes only a false pre-audit; post-write inspection/audit failure reports partial commit', async () => {
    const f = fixture(); f.setFail(true);
    await assert.rejects(f.notes.write({ action: 'update', id: BLOCK, markdown: 'bad', agent_uri: URI }), /native write failed/);
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], '');
    f.setFail(false);
    const request = async (path, data) => { const reply = await f.request(path, data); if (path.endsWith('/updateBlock')) f.setFailStamp(true); return reply; };
    const result = await createAgentNotes(request, f.storage).write({ action: 'update', id: BLOCK, markdown: 'committed', agent_uri: URI });
    assert.equal(result.write_applied, true);
    assert.match(result.error, /audit/);
});

test('empty existing baseline self-reverts without being mistaken for NEW; geometry preserves audit fields', async () => {
    const f = fixture(); f.blocks.get(BLOCK).text = '';
    await f.notes.write({ action: 'update', id: BLOCK, markdown: 'Changed', agent_uri: URI });
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], '\u200b');
    await f.notes.metadata(BLOCK, { 'custom-canvas': '10,20,60,60' }, URI);
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], '\u200b');
    await f.notes.write({ action: 'update', id: BLOCK, markdown: '', agent_uri: URI });
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], '');
    assert.equal(f.blocks.has(BLOCK), true);
});

test('soft lint inspects only touched visible leaves and stays advisory; native HTML entities and code are preserved', async () => {
    const f = fixture();
    const result = await f.notes.write({ action: 'append', id: ROOT, markdown: 'first\nline', agent_uri: URI, block_limit: 0 });
    assert.equal(result.write_applied, true);
    assert.deepEqual(result.warnings.map(w => w.kind), ['multiline-paragraph']);
    assert.equal(result.tagged.length, 1);
    const blocks = inspectAgentDOM('<div data-node-id="a" data-type="NodeList"><div data-node-id="b" data-type="NodeCodeBlock"><div contenteditable="true">&lt;x&gt;&#10;&#x4e2d;</div></div><div data-node-id="c" data-type="NodeCustomBlock" data-info="ontology/openui"><div contenteditable="true">' + 'word '.repeat(200) + '</div></div></div>');
    assert.equal(blocks.get('b').visible, '<x>\n中');
    enforceTextLimit([...blocks.values()], 1);
    assert.deepEqual(softLint([...blocks.values()], 1), []);
});

test('both writers reject the entire request before staging, including 47 words and a later oversized block', async () => {
    const f = fixture(), r = registry();
    r.api.storage = f.storage;
    r.api.client.fetch = async (path, { body }) => {
        const data = await f.request(path, JSON.parse(body));
        return { ok: true, json: async () => ({ code: 0, data }) };
    };
    await createAgentCapabilities(r.api, {}).start();
    const prose = 'alpha '.repeat(46) + 'representation';
    assert.equal(prose.length, 290);
    assert.equal(prose.split(' ').length, 47);
    for (const [name, input] of [
        ['note_write', { action: 'update', id: BLOCK }],
        ['create_node', { notebook: ROOT, path: '/New', near: BLOCK }],
    ]) {
        const write = (markdown, extra) => r.tools.get(name).handler({ ...input, markdown, agent_uri: URI, block_limit: 0, ...extra });
        await assert.rejects(write(prose), /count=290, limit=200/);
        await assert.rejects(write('first\n\n' + '😀'.repeat(201)), /count=201, limit=200/);
        await assert.rejects(write(prose, { maxTextChars: 500 }), /maxTextChars/);
    }
    assert.ok(f.calls.every(c => c.path.startsWith('/api/lute/')));
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], undefined);
});

test('each request reads the native limit and counts each visible block separately', async () => {
    const f = fixture();
    const write = markdown => f.notes.write({ action: 'update', id: BLOCK, markdown, agent_uri: URI });
    const boundary = '😀字'.repeat(100);
    await write(boundary + '\n\n' + boundary);
    f.storage.settings = { maxTextChars: 3 };
    await assert.rejects(write('😀字ab'), /count=4, limit=3/);
    await write('😀字a');
    assert.equal(f.blocks.get(BLOCK).attrs[BEFORE_AGENT], 'Original & human');
    f.storage.settings = { maxTextChars: 0 };
    await assert.rejects(write(boundary + 'x'), /count=201, limit=200/);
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
    const f = registry(), caps = createAgentCapabilities(f.api, { files: () => [] });
    await caps.start();
    assert.deepEqual([...f.tools.keys()], ['note_write','create_node','canvas','prefab','agent_contract']);
    const contract = await f.tools.get('agent_contract').handler({});
    assert.equal(contract.endpoint, '/mcp');
    assert.equal(contract.capabilities.length, 5);
    assert.deepEqual(await f.tools.get('prefab').handler({action:'list'}), {files:[]});
    assert.equal(contract.policy.default, 'deny');
    assert.equal(contract.policy.overrides['native/backend/block'], 'deny');
    assert.equal(contract.policy.overrides['native/backend/http_request'], 'deny');
    assert.equal(contract.policy.overrides['native/backend/sql'], 'allow');
    for (const tool of contract.capabilities) assert.equal(contract.policy.overrides[tool.id], 'allow');
    assert.deepEqual(f.tools.get('prefab').record.actionEffects.develop, { localRead: true, localWrite: true });
    await assert.rejects(f.tools.get('note_write').handler({ action:'update', id:BLOCK, markdown:'x', agent_uri:URI, attrs:{} }));
    const handler = f.tools.get('prefab').handler;
    await caps.stop();
    assert.equal(f.tools.size, 0);
    await assert.rejects(handler({action:'list'}), /unloading/);
});

test('partial registration rolls back and capability unload drains active handlers', async () => {
    const failed = registry('canvas');
    await assert.rejects(createAgentCapabilities(failed.api, {}).start(), /registration failed/);
    assert.equal(failed.tools.size, 0);
    const f = registry(); let release;
    const gate = new Promise(resolve => { release = resolve; });
    const caps = createAgentCapabilities(f.api, { develop: () => gate }); await caps.start();
    const running = f.tools.get('prefab').handler({action:'develop',name:'helper.ts',source:'export const value = 1;',agent_uri:URI});
    await new Promise(resolve => setTimeout(resolve,0));
    const stop = caps.stop();
    assert.equal(f.tools.size, 5);
    release([]); await running; await stop;
    assert.equal(f.tools.size, 0);
});

test('visible baselines handle native escaped attributes, comments, codepoints and CJK', () => {
    const blocks = inspectAgentDOM('<!-- native --><div data-node-id="a" data-type="NodeParagraph" memo="a &gt; b"><div contenteditable="true">&#x1f600;&lt;a&gt;<br>第二行</div></div>');
    assert.equal(blocks.get('a').visible, '😀<a>\n第二行');
    const leaves = inspectAgentDOM('<div data-node-id="list" data-type="NodeList">'
        + '<div data-node-id="a" data-type="NodeParagraph"><div contenteditable="true"><span data-type="a" data-href="https://host/path">😀</span> <span data-type="code">字&amp;</span></div></div>'
        + '<div data-node-id="b" data-type="NodeParagraph"><div contenteditable="true">next</div></div></div>');
    enforceTextLimit([...leaves.values()], 4);
    assert.throws(() => enforceTextLimit([...leaves.values()], 3), /count=4, limit=3/);
    assert.deepEqual(softLint([...leaves.values()], 1), [{ kind: 'document-block-count', count: 2, limit: 1 }]);
});

test('OpenUI display literals fail before any kernel request', async () => {
    const f = fixture();
    const title = '字'.repeat(41), label = '字'.repeat(25);
    for (const [component, field, limit] of [
        [`Text("${title}")`, 'Text.text', 40], ['Text("first\\nsecond")', 'Text.text', 40],
        [`Button("${label}", [])`, 'Button.label', 24], ['Button("Run\\nQuery", [])', 'Button.label', 24],
        [`Input("id", "${label}")`, 'Input.label', 24],
    ]) {
        const markdown = `;;;ontology/openui\nroot = Stack([Text("OK"), ${component}])\n;;;`;
        await assert.rejects(f.notes.write({ action: 'update', id: BLOCK, markdown, agent_uri: URI }),
            error => error.message.includes(field) && error.message.includes(String(limit)));
    }
    assert.deepEqual(f.calls, []);
});

test('OpenUI accepts 40-character titles and short multiword actions', () => {
    const title = '😀'.repeat(40);
    const markdown = `;;;openui\nroot = Stack([Text("${title}"),
        Button("Open File", []), Button("Run Query", []), Button("Copy Link", []), Button("${'x'.repeat(24)}", [])])\n;;;`;
    assert.equal(agentMarkdown(markdown), markdown);
});

test('OpenUI limits skip data, references, expressions and non-display arguments', () => {
    const long = 'a literal value longer than forty characters';
    const source = `root = Stack([Text(ref), Text($value), Text("${long}" + ref),
        Text("https://example.org/a/long/path"), Text("/example/long/path/to/a/file"),
        Text("siyuan://blocks/fixture"), Input("very_long_identifier_for_a_field", "Name", "${long}"),
        Diagram("first -> second
second -> third"), Button("Run", [])])
ref = "${long}"
data = Query("http", {url: "https://example.org", body: "${long}"})
save = Mutation("http", {body: "${long}"})`;
    const markdown = `${long}\n;;;openui\n${source}\n;;;`;
    assert.equal(agentMarkdown(markdown), markdown);
    assert.doesNotThrow(() => agentMarkdown('```js\nText("' + long + '")\n```'));
});

test('OpenUI checks respect enclosing Markdown and longer closing fences', () => {
    const example = '```openui\nroot = Text("This is far too long for a small display label")\n```';
    const documentation = '````markdown\n' + example + '\n````';
    assert.equal(agentMarkdown(documentation), documentation);
    assert.throws(() => agentMarkdown(documentation + '\n' + example + '`'), /Text.text.*40/);
});

test('underscore-prefixed identifiers are not prose', () => {
    const markdown = ';;;ontology/openui\nroot = Text("_very_long_identifier_12345678901234567890")\n;;;';
    assert.equal(agentMarkdown(markdown), markdown);
});

test('both native writers reject bad links before kernel access and suggest a URI', async () => {
    const f = registry();
    await createAgentCapabilities(f.api, { files: () => [] }).start();
    const target = '/assets/vr-generation-research/BIG_PICTURE.md';
    const invalid = error => error.message.includes(target) && error.message.includes('https://host/path');
    const write = { action: 'update', id: BLOCK, agent_uri: URI, markdown: '[index](' + target + ')' };
    const create = { notebook: ROOT, path: '/New', near: BLOCK, agent_uri: URI, markdown: '[index][ID]\n\n[id]: <' + target + '>' };
    await assert.rejects(f.tools.get('note_write').handler(write), invalid);
    await assert.rejects(f.tools.get('create_node').handler(create), invalid);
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
