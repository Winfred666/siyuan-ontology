import assert from 'node:assert/strict';
import test from 'node:test';
import { frontendModule } from './test-modules.mjs';

const { render, dispose, unsafeAttribute } = await import(frontendModule('./Diagram.tsx'));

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

test('D2 preserves native app anchors while stripping active content', async t => {
    t.after(dispose);
    const svg = await render('Editor: {link: "vscode://file/example"}');
    for (const name of ['href', 'xlink:href']) {
        assert.ok(svg.includes(name + '="vscode://file/example"'));
        assert.equal(unsafeAttribute('a', name, 'vscode://file/example'), false);
        assert.equal(unsafeAttribute('a', name, 'java\nscript:alert(1)'), true);
    }
    assert.equal(unsafeAttribute('svg', 'onload', 'alert(1)'), true);
});
