import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
const hooks = registerHooks({ resolve(name, context, next) { return next(name.startsWith('.') && !/\.\w+$/.test(name) ? name + '.ts' : name, context); } });
const { agentMarkdown } = await import('./notes.ts');
const { createAgentCapabilities } = await import('./capabilities.ts');
const { enforceTextLimit, inspectAgentDOM, softLint } = await import('../../../backend_core/host_capa/text.ts');
const { planGeometry } = await import('../../../backend_core/geometry.ts');
hooks.deregister();
const ROOT = '20261211000000-aaaaaaa', BLOCK = '20261211000000-bbbbbbb';
const URI = 'https://example.org/session/test';
const update = markdown => ({ action: 'update', id: BLOCK, markdown });
const batch = (...operations) => ({ agent_uri: URI, reason: 'Revise examples', operations });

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
    await assert.rejects(handler(batch()));
    await assert.rejects(handler(batch(update('{: custom-foo="invalid"}'))), /IAL/);
    assert.deepEqual(calls, []);
    const create = { action: 'create_node', notebook: ROOT, path: '/New', near: BLOCK, markdown: '😀'.repeat(201) };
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
    assert.deepEqual([...f.tools.keys()], ['write_batch','canvas','agent_contract']);
    const contract = await f.tools.get('agent_contract').handler({});
    assert.equal(contract.endpoint, '/mcp');
    assert.equal(contract.capabilities.length, 3);
    assert.equal(contract.policy.default, 'deny');
    assert.equal(contract.policy.overrides['native/backend/block'], 'deny');
    assert.equal(contract.policy.overrides['native/backend/http_request'], 'deny');
    assert.equal(contract.policy.overrides['native/backend/sql'], 'allow');
    for (const tool of contract.capabilities) assert.equal(contract.policy.overrides[tool.id], 'allow');
    const { record, handler: write } = f.tools.get('write_batch');
    assert.deepEqual(record.effects, { localRead: true, localWrite: true });
    assert.deepEqual(record.inputSchema.required, ['agent_uri', 'reason', 'operations']);
    assert(!record.inputSchema.properties.reason.pattern.includes('\\u'));
    await assert.rejects(write(batch({ ...update('x'), attrs: {} })));
    await assert.rejects(write(batch({ action: 'accept', id: BLOCK })));
    const handler = f.tools.get('agent_contract').handler;
    await caps.stop();
    assert.equal(f.tools.size, 0);
    await assert.rejects(handler({}), /unloading/);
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
    assert.equal(f.tools.size, 3);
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

test('OpenUI display literals fail before any kernel request', () => {
    const title = '字'.repeat(41), label = '字'.repeat(25);
    for (const [component, field, limit] of [
        [`Text("${title}")`, 'Text.text', 40], ['Text("first\\nsecond")', 'Text.text', 40],
        [`Button("${label}", [])`, 'Button.label', 24], ['Button("Run\\nQuery", [])', 'Button.label', 24],
        [`Input("id", "${label}")`, 'Input.label', 24],
    ]) {
        const markdown = `;;;ontology/openui\nroot = Stack([Text("OK"), ${component}])\n;;;`;
        assert.throws(() => agentMarkdown(markdown),
            error => error.message.includes(field) && error.message.includes(String(limit)));
    }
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

test('batch edits and creations reject bad links before kernel access and suggest a URI', async () => {
    const f = registry();
    await createAgentCapabilities(f.api).start();
    const target = '/assets/vr-generation-research/BIG_PICTURE.md';
    const invalid = error => error.message.includes(target) && error.message.includes('https://host/path');
    const write = { action: 'update', id: BLOCK, markdown: '[index](' + target + ')' };
    const create = { action: 'create_node', notebook: ROOT, path: '/New', near: BLOCK, markdown: '[index][ID]\n\n[id]: <' + target + '>' };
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
