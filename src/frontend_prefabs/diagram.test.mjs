import assert from 'node:assert/strict';
import test from 'node:test';
import { frontendModule } from './test-modules.mjs';

const { render, dispose, follow, unsafeAttribute } = await import(frontendModule('./Diagram.tsx'));

test('D2 shares renders, preserves SVG styling and retries syntax errors', async t => {
    t.after(dispose);
    const code = 'Input -> Output';
    const pending = render(code);
    assert.equal(render(code), pending);
    assert.match(await pending, /<svg .*<style>.*<text [^>]*>Input<\/text>/s);
    assert.equal(render(code), pending);
    const invalid = render('x: {');
    await assert.rejects(invalid, /maps must be terminated/);
    const retry = render('x: {');
    assert.notEqual(retry, invalid);
    await assert.rejects(retry);
});

test('delegated links prevent native navigation and dispatch open_url once', () => {
    for (const url of ['openui://Text?text=Demo', 'siyuan://blocks/20261210121212-abcdefg']) {
        const calls = [];
        const event = new Event('click', { cancelable: true });
        follow(event, url, (...args) => calls.push(args));
        assert.equal(event.defaultPrevented, true);
        assert.deepEqual(calls, [['', undefined, { type: 'open_url', params: { url } }]]);
    }
});

test('unsupported D2 links lose both native navigation attributes before mount', async t => {
    t.after(dispose);
    const svg = await render('Blocked: {link: unregistered://example}');
    const links = [...svg.matchAll(/(xlink:href|href)="(unregistered:[^"]+)"/g)];
    assert.deepEqual(links.map(([, name]) => name).sort(), ['href', 'xlink:href']);
    assert.deepEqual(links.filter(([, name, value]) => !unsafeAttribute('a', name, value)), []);
});
