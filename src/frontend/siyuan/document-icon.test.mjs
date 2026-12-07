import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const source = readFileSync(new URL('./document-icon.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
}).outputText.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const { NativeDocumentIcon } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('native image icons never start browser image drags', t => {
    const previous = globalThis.window;
    globalThis.window = { siyuan: { storage: { 'local-images': { file: 'uploaded/default.png' } } } };
    t.after(() => { if (previous) globalThis.window = previous; else delete globalThis.window; });
    for (const icon of [undefined, 'uploaded/icon.png', 'https://example.com/icon.png', 'api/icon/getDynamicIcon?color=red']) {
        const markup = renderToStaticMarkup(createElement(NativeDocumentIcon, { icon, size: 40 }));
        assert.match(markup, /<img [^>]*draggable="false"/);
    }
    const emoji = renderToStaticMarkup(createElement(NativeDocumentIcon, { icon: '1f680', size: 40 }));
    assert.match(emoji, /🚀/);
    assert.doesNotMatch(emoji, /draggable="true"/);
});
