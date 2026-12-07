import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('./document-links.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
}).outputText;
const { markdownLinks, dragDocumentLinks, copyDocumentLinks } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const documents = [{ id: '20261203120000-abc1234', label: 'A [B]' }, { id: '20261203110000-xyz5678', label: 'Second' }];
const expected = '[A \\[B\\]](siyuan://blocks/20261203120000-abc1234)\n[Second](siyuan://blocks/20261203110000-xyz5678)';

test('point/group clipboard and drag use the same Markdown serializer, without native reference payloads', async t => {
    const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const writes = [];
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { async writeText(text) { writes.push(text); } } } });
    t.after(() => { if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor); else delete globalThis.navigator; });
    assert.equal(markdownLinks([...documents, documents[0]]), expected);
    const data = new Map(), transfer = { setData(type, value) { data.set(type, value); } };
    dragDocumentLinks(documents, transfer);
    assert.deepEqual([...data], [['text/plain', expected], ['text/markdown', expected], ['text/html', '<a href="siyuan://blocks/20261203120000-abc1234">A [B]</a><br><a href="siyuan://blocks/20261203110000-xyz5678">Second</a>']]);
    assert.equal(transfer.effectAllowed, 'copyMove');
    await copyDocumentLinks(async () => ({ nodes: documents }), documents.map(d => d.id));
    assert.equal(writes.at(-1), expected);
    await copyDocumentLinks(async () => ({ nodes: documents }), documents[0].id);
    assert.equal(writes.at(-1), expected.split('\n')[0]);
});
