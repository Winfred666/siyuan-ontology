import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { frontendModule, mockExec } from './test-modules.mjs';

const { fleetHistory, readFleet } = await import(frontendModule('./fleet-stats.ts'));
const { FleetView } = await import(frontendModule('./FleetStats.tsx'));
const timestamp = '2026-12-04T16:00:00Z';
const sample = (machine, time = timestamp) => ({ timestamp: time, machines: { mac: machine } });
const online = { status: 'online', cpu: 0, memory: { pct: 42.1, used_gb: 8, total_gb: 16 }, disk: { '/': { pct: 61.2 } },
    gpu: { primary: { util_pct: 33.3 }, secondary: { util_pct: 98 } } };
const history = fleetHistory([sample(online)], 'mac', Date.parse(timestamp));
const render = (data, mode = 'tab') => renderToStaticMarkup(createElement(FleetView, { data, mode }));

test('read-only card preserves real zero, first GPU and missing readings without SVG or edit controls', () => {
    const markup = render(history, 'card');
    assert.equal(markup.replace(/<[^>]*>/g, ''), 'M42.1%D61.2%G33.3%C0.0%');
    assert.doesNotMatch(markup, /<svg|<input|<button/);
    const missing = render(fleetHistory([sample({ status: 'online', cpu: 0 })], 'mac'), 'card');
    assert.equal(missing.replace(/<[^>]*>/g, ''), 'MN/ADN/AGN/AC0.0%');
});

test('tab and note retain every metric, history and source timestamp without demo editing', () => {
    for (const mode of ['tab', 'block']) {
        const markup = render(history, mode);
        for (const title of ['CPU', 'RAM', '/', 'GPU primary', 'GPU secondary']) assert.ok(markup.includes(`aria-label="${title} history"`));
        assert.match(markup, /8 \/ 16 GiB/);
        assert.match(markup, /Sample 2026-12-04T16:00:00Z/);
        assert.doesNotMatch(markup, /<input|<button|ontology-chart-editable/);
    }
});

test('history keeps gaps for asleep, missing and unavailable samples, never interpolates fabricated zeros', () => {
    const data = fleetHistory([sample(online), sample({ status: 'asleep', cpu: 99, last_seen: timestamp }, '2026-12-04T16:01:00Z'),
        sample({ status: 'online', cpu: null, errors: ['cpu'] }, '2026-12-04T16:02:00Z')], 'mac', Date.parse(timestamp) + 900000);
    assert.deepEqual(data.panels[0].values, [0, null, null]);
    assert.equal(data.panels[0].value, 'Unavailable');
    const missingLatest = fleetHistory([sample(online), { timestamp, machines: {} }], 'mac');
    assert.equal(missingLatest.panels.length, 5);
    assert.deepEqual(missingLatest.panels[0].values, [0, null]);
    assert.equal(missingLatest.panels[0].value, 'Unavailable');
    assert.equal(data.status, 'stale · online');
    assert.match(data.detail, /Unavailable: cpu/);
    const asleep = fleetHistory([sample({ ...online, status: 'asleep', last_seen: timestamp })], 'mac');
    assert.equal(asleep.panels[0].value, 'Unavailable');
    assert.match(asleep.detail, /Last seen/);
    assert.match(render(fleetHistory([], 'mac')), /Waiting for the collector/);
    assert.match(render(fleetHistory([sample({ status: 'online' })], 'mac')), /History unavailable/);
    assert.throws(() => fleetHistory({}, 'mac'), /Invalid fleet-stats history/);
    assert.throws(() => fleetHistory([{}], 'mac'), /Invalid fleet-stats sample/);
});

test('Fleet reads only the existing command via the shared Exec transport and surfaces failures', async t => {
    const calls = mockExec(t, { stdout: JSON.stringify([sample(online)]), stderr: '', exit_code: 0 });
    assert.equal((await readFleet({ machine: 'mac', runtime: 'mac' }, new AbortController().signal)).panels[0].value, '0.0%');
    assert.deepEqual(calls, [{ runtime: 'mac', argv: ['fleet-stats', 'status', 'mac', '-n', '24'] }]);
    mockExec(t, { stdout: '', stderr: 'collector missing', exit_code: 127 });
    await assert.rejects(readFleet({ machine: 'mac' }, new AbortController().signal), /collector missing/);
});
