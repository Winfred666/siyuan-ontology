import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createLibrary, Renderer } from '@openuidev/react-lang';
import { frontendModule } from './test-modules.mjs';

const { default: Chart } = await import(frontendModule('./Chart.tsx'));
const { ChartView } = await import(frontendModule('./chart-view.tsx'));
const { OpenUIEnvironment } = await import(frontendModule('../frontend_core/fcomponent/openui-environment.ts'));
const library = createLibrary({ components: [Chart], root: 'Chart' });
const render = (values = [65, 25, 10], kind = 'bar', mode = 'block', interactive = true) => renderToStaticMarkup(createElement(OpenUIEnvironment, {
    value: { mode, interactive },
}, createElement(Renderer, { response: `root = Chart("studio", "Studio rhythm", ["Focus", "Explore", "Rest"], ${JSON.stringify(values)}, "${kind}")`, library })));

test('Chart renders supplied values in note/card/tab, with direct-manipulation controls and no execution', t => {
    t.mock.method(globalThis, 'fetch', () => { throw new Error('Chart must not fetch'); });
    for (const mode of ['block', 'card', 'tab']) {
        const markup = render([65, 25, 10], 'pie', mode);
        assert.match(markup, /Studio rhythm pie chart/);
        assert.match(markup, /<strong>65<\/strong>/);
        assert.match(markup, /aria-label="Increase Focus"/);
        assert.match(markup, /Select a slice/);
        assert.doesNotMatch(markup, /<input|Loading|exec/);
    }
});

test('bar/line/pie switcher reflects the model, edits are disabled when the host is noninteractive', () => {
    for (const kind of ['bar', 'line', 'pie']) assert.match(render(undefined, kind), new RegExp(`aria-pressed="true"[^>]*>${kind}`));
    assert.match(render(undefined, 'bar', 'card', false), /disabled=""[^>]*>bar/);
    assert.match(render([1]), /Chart needs one nonnegative value per label/);
    assert.match(render([-1, 2, 3]), /Chart needs one nonnegative value per label/);
});

test('shared view reports empty/missing and all-zero pie honestly', () => {
    const render = (points, kind) => renderToStaticMarkup(createElement(ChartView, { points, kind, label: 'History' }));
    assert.match(render([], 'line'), /History unavailable/);
    assert.match(render([{ label: 'missing', value: null }], 'line'), /History unavailable/);
    assert.match(render([{ label: 'zero', value: 0 }], 'pie'), /No positive values/);
    assert.match(render([{ label: 'zero', value: 0 }], 'bar'), /aria-label="History"/);
});


test('URI JSON arrays and OpenUI arrays share the same model without a caller compiler', () => {
    const markup = renderToStaticMarkup(createElement(Renderer, { library,
        response: 'root = Chart("uri", "URI chart", "[\\\"Focus\\\",\\\"Rest\\\"]", "[40,60]", "pie")' }));
    assert.match(markup, /URI chart pie chart/);
    assert.match(markup, /<strong>40<\/strong>/);
});
