import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';

const cache = new Map();
export function frontendModule(path) {
    const url = new URL(path, import.meta.url);
    if (cache.has(url.href)) return cache.get(url.href);
    const code = ts.transpileModule(readFileSync(url, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText.replace(/import ["']\.\/[^"'\n]+\.css["'];?/g, '').replace(/from ['"]([^'"\n]+)['"]/g, (_, specifier) => {
        if (!specifier.startsWith('.')) return `from ${JSON.stringify(import.meta.resolve(specifier))}`;
        const target = new URL(specifier, url);
        const file = ['.ts', '.tsx'].map(ext => new URL(target.href + ext)).find(existsSync);
        return `from ${JSON.stringify(frontendModule(file.href))}`;
    });
    const result = 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
    cache.set(url.href, result);
    return result;
}

export function mockExec(t, result = { stdout: '', stderr: '', exit_code: 0 }) {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        if (url === '/plugin/private/ontology/command/config') return Response.json({ endpoint: 'http://localhost/exec' });
        if (url !== 'http://localhost/exec' || options.method !== 'POST') throw new Error('Expected HTTP POST /exec');
        if (options.headers['Content-Type'] !== 'application/json') throw new Error('Expected JSON request');
        const action = JSON.parse(options.body);
        calls.push(action);
        return Response.json(typeof result === 'function' ? await result(action) : result);
    });
    return calls;
}
