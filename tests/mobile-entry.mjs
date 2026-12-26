import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { desktopRecovery } from './desktop-recovery.mjs';

const { chromium, webkit, devices } = createRequire(join(homedir(), '.local/share/featssship/okf-headless-review/package.json'))('playwright');
const petals = '/api/petal/loadPetals';
const bundle = '/plugin/private/ontology/prefabs/bundle';
const renderer = /^\/plugins\/ontology\/.*\.js$/;
const tabs = 'Library - Tabs accordion and steps';
const textAndCode = 'Library - Text and code';
const pathOf = request => new URL(request.url()).pathname;

function observeStartup() {
  performance.setResourceTimingBufferSize(1000);
  const root = document.documentElement;
  new MutationObserver(records => {
    for (const { target, attributeName, oldValue } of records) {
      if (target !== document.documentElement) continue;
      const value = target.getAttribute(attributeName);
      if (oldValue === 'failed') window.reportStartup('failed', performance.now());
      window.reportStartup(value, performance.now());
    }
  }).observe(root ?? document, { subtree: !root, attributeOldValue: true,
    attributeFilter: ['data-startup-state', 'data-startup-stage'] });
  window.addEventListener('siyuan-startup-error', () => window.reportStartup('failed', performance.now()));
  new MutationObserver(records => {
    for (const { addedNodes } of records) {
      for (const node of addedNodes) {
        const error = '.b3-snackbar--error, .ontology-view-error';
        if (node.matches?.(error) || node.querySelector?.(error)) window.reportStartup('plugin-error', performance.now());
      }
    }
  }).observe(document, { subtree: true, childList: true });
}

async function throttle(page, url, statuses) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  const { ruleIds } = await cdp.send('Network.emulateNetworkConditionsByRule', {
    offline: false,
    matchedNetworkConditions: [{ urlPattern: new URL(petals, url).href, latency: 120,
      downloadThroughput: 320_000 / 8, uploadThroughput: -1 }],
  });
  const urls = new Map();
  cdp.on('Network.requestWillBeSent', ({ requestId, request }) => {
    const path = new URL(request.url).pathname;
    if (renderer.test(path)) urls.set(requestId, path);
  });
  cdp.on('Network.responseReceivedExtraInfo', ({ requestId, statusCode }) => {
    if (urls.has(requestId)) statuses.set(urls.get(requestId), statusCode);
  });
  let applied = 0;
  cdp.on('Network.requestWillBeSentExtraInfo', ({ appliedNetworkConditionsId }) => {
    if (appliedNetworkConditionsId === ruleIds[0]) applied++;
  });
  return () => applied;
}

async function search(page, title) {
  await page.locator('#mobileBottomBarSearch').tap();
  await page.locator('#toolbarSearch').fill(title);
  const item = page.locator('[data-type="search-item"]').getByText(title, { exact: true }).first();
  await item.tap({ trial: true });
  return item;
}

async function firstUse(page, image, run) {
  async function capture(element, name) {
    run.stagesMs[name] = Math.round(await page.evaluate(() => performance.now()));
    await element.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await element.screenshot({ path: image(name), scale: 'css' });
    await element.evaluate(el => el.closest('.protyle-content').scrollTo(0, 0));
  }

  const titles = run.launch === 'cold' ? [tabs] : [textAndCode, 'Flow diagram'];
  const item = await search(page, titles[0]);
  run.stagesMs.search = Math.round(await page.evaluate(() => performance.now()));
  if (run.assets.some(path => /\/(openui|canvas|d2|worker)-/.test(path))) run.errors.push('Renderer requested before opening a document');
  await page.screenshot({ path: image('search'), scale: 'css',
    clip: { x: 0, y: 0, width: page.viewportSize().width, height: 285 } });
  await item.tap();
  const content = page.locator('.ontology-openui-inline .ontology-openui-content');
  if (titles[0] === tabs) {
    await content.getByText('First tab content', { exact: true }).waitFor();
    await capture(content, 'openui');
  } else {
    const syntax = content.locator('.openui-code-block-syntax-highlighter').filter({ hasText: 'const reviewed' });
    await syntax.locator('code span[style*="color"]').first().waitFor();
    await capture(syntax, 'highlight');
    await (await search(page, titles[1])).tap();
    const diagram = page.locator('.ontology-d2-inline .ontology-d2');
    await diagram.locator('svg[data-d2-version]').filter({ hasText: 'Output' }).waitFor();
    await capture(diagram, 'd2');
  }
  await page.locator('#toolbarTabs').tap();
  for (const title of titles) {
    const close = page.locator('.mobile-tabs__item').filter({ hasText: title }).locator('.mobile-tabs__close');
    if (title !== titles.at(-1)) await close.tap();
    else await Promise.all([close.tap(), page.waitForEvent('requestfinished', request => {
      if (pathOf(request) !== '/api/storage/setLocalStorageVal') return false;
      const { key, val } = request.postDataJSON();
      return key === 'local-mobile-tabs' && val.tabs.length === 0;
    })]);
  }
  await page.locator('#emptySearch').waitFor();
}

async function launch(page, url, run, image, requests) {
  const response = run.launch === 'reload' ? await page.reload() : await page.goto(url);
  if (run.launch !== 'reload') assert.equal(pathOf(response.request().redirectedFrom()), '/');
  run.path = pathOf(response);
  assert.equal(run.path, '/stage/build/mobile/');
  assert.equal(response.status(), 200);
  const state = await page.waitForFunction(() => {
    const state = document.documentElement.dataset.startupState;
    return ['failed', 'ready'].includes(state) && state;
  }, null, { timeout: 45_000 });
  if (await state.jsonValue() === 'failed') {
    await page.locator('.startup-error__container').screenshot({ path: image('failed'), scale: 'css' });
  }
  await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready' &&
    window.siyuan?.isReady && !document.getElementById('loading'), null, { timeout: 15_000 });
  await page.waitForFunction(() => window.siyuan.ws.app.plugins.some(p => p.name === 'ontology' && p.setting));
  run.stagesMs.initialized = Math.round(await page.evaluate(() => performance.now()));
  const stages = Object.values(run.stagesMs);
  if (stages.some((ms, i) => ms - (stages[i - 1] ?? 0) >= 30_000)) run.errors.push('Startup stage stalled');
  run.plugins = await page.evaluate(() => window.siyuan.ws.app.plugins.filter(p => p.name === 'ontology')
    .map(p => ({ initialized: typeof p.customBlockRenders?.openui?.render === 'function' })));
  assert.deepEqual(run.plugins, [{ initialized: true }]);
  assert.equal(requests.length, 1, 'Expected a single loadPetals POST');
  const [request] = requests;
  assert.equal(request.method(), 'POST');
  assert.equal(request.postDataJSON().frontend, 'browser-mobile');
  const petalsResponse = await request.response();
  const { responseEnd, responseStart } = request.timing();
  run.loadPetals = { status: petalsResponse.status(), headerMs: Math.round(responseStart),
    durationMs: Math.round(responseEnd), bytes: (await request.sizes()).responseBodySize,
    encoding: petalsResponse.headers()['content-encoding'] };
  assert.equal(run.loadPetals.status, 200);
  assert.ok(run.loadPetals.bytes > 0, 'Missing plugin transfer');
  if (responseEnd <= 0 || responseEnd >= 30_000) run.errors.push('Expected a loadPetals transfer under 30 s');
  if (run.loadPetals.bytes >= 150_000 || responseEnd >= 5_000) run.errors.push('Exceeded the 150 kB / 5 s POST budget');
  const { code, data } = await petalsResponse.json();
  assert.equal(code, 0);
  const enabled = data.filter(p => p.name === 'ontology' && p.enabled);
  assert.equal(enabled.length, 1);
  assert.ok(enabled[0].js === readFileSync('dist/index.js', 'utf8') && enabled[0].kernel.js === readFileSync('dist/kernel.js', 'utf8'),
    'Gallery served a different plugin build');
  await firstUse(page, image, run);
}

async function checkChunks(page, run, statuses, previous) {
  const timings = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(e => e.name.includes('/plugins/ontology/') && new URL(e.name).pathname.endsWith('.js'))
    .map(e => ({ path: new URL(e.name).pathname, status: e.responseStatus || 200, encodedBytes: e.encodedBodySize,
      transferBytes: e.transferSize, durationMs: e.duration >= 0 ? Math.round(e.duration) : null })));
  run.chunks = timings.map(entry => ({ ...entry, status: statuses.get(entry.path) ?? entry.status }));
  for (const path of run.assets) assert.match(path, /^\/plugins\/ontology\/asset\/[\w-]+-[\w-]{8}\.js$/);
  for (const name of ['ui', 'openui', ...run.launch === 'cold' ? [] : ['d2', 'worker']]) {
    const chunk = run.chunks.find(entry => entry.path.includes('/' + name + '-'));
    assert.ok(chunk, 'Missing ' + name + ' GET');
  }
  if (run.engine === 'chromium' && run.launch !== 'cold') {
    for (const chunk of run.chunks) {
      if (run.launch === 'reload' && /\/(d2|worker)-/.test(chunk.path)) continue;
      assert.ok(chunk.encodedBytes > 0 && previous.chunks.some(entry => entry.path === chunk.path), 'Missing or changed chunk: ' + chunk.path);
      assert.ok(chunk.transferBytes === 0 || chunk.status === 304, 'Downloaded again: ' + chunk.path);
    }
  }
}

async function exercise(type, device, url, evidenceDir, results) {
  const browser = await type.launch();
  try {
    const context = await browser.newContext({ ...devices[device], locale: 'en-US' });
    context.setDefaultTimeout(10_000);
    const statuses = new Map();
    let run;
    let requests;
    let page;
    let applied;
    await context.exposeFunction('reportStartup', (stage, ms) => {
      run.stagesMs[stage] ??= Math.round(ms);
      if (['failed', 'plugin-error'].includes(stage) && !run.errors.includes(stage)) run.errors.push(stage);
    });
    await context.addInitScript(observeStartup);
    context.on('page', tab => {
      tab.on('pageerror', error => {
        const savingTabsOnUnload = type === webkit && run.launch === 'reload' && !run.stagesMs.loading &&
          error.message.endsWith('/api/storage/setLocalStorageVal due to access control checks.');
        if (!savingTabsOnUnload) run.errors.push(error.message);
      });
    });
    context.on('console', message => {
      if (message.type() !== 'error') return;
      const path = message.location().url;
      if (path.includes('/stage/build/mobile/main.') && message.text() === 'Need remove unused code') return;
      if (path.endsWith(bundle) && message.text().includes('404')) return;
      run.errors.push(message.text());
    });
    context.on('request', request => {
      if (pathOf(request) === petals) requests.push(request);
      if (renderer.test(pathOf(request))) {
        run.assets.push(pathOf(request));
        if (request.method() !== 'GET' || new URL(request.url()).origin !== new URL(url).origin) run.errors.push('Non-local plugin GET');
      }
    });
    context.on('response', response => {
      const path = pathOf(response);
      if (path === bundle && response.status() === 404) return;
      if ((path.includes('/ontology/') || path === petals) && response.status() >= 400) run.errors.push(path + ' ' + response.status());
    });
    context.on('requestfailed', request => {
      const path = pathOf(request);
      if (path === petals || path.includes('/ontology/')) run.errors.push(path + ' ' + request.failure().errorText);
    });
    const modes = type === chromium ? ['cold', 'reload', 'reopen'] : ['cold', 'reload'];
    for (const mode of modes) {
      if (mode === 'reopen') await page.close();
      if (mode !== 'reload') {
        page = await context.newPage();
        await page.addLocatorHandler(page.locator('.b3-dialog:has([data-ontology-setup])'),
          dialog => dialog.locator('.b3-dialog__close').tap());
        applied = type === chromium && await throttle(page, url, statuses);
      }
      run = { engine: type.name(), device, viewport: page.viewportSize(), launch: mode,
        throttle: applied ? 'loadPetals 320 kbps, 120 ms' : 'none', stagesMs: {}, errors: [], assets: [] };
      results.push(run);
      requests = [];
      statuses.clear();
      const image = label => join(evidenceDir, [type.name(), mode, label].join('-') + '.png');
      const before = applied && applied();
      try {
        await launch(page, url, run, image, requests);
        assert.ok('plugins' in run.stagesMs && 'ready' in run.stagesMs, 'Missing native plugin or ready stage');
        if (applied) assert.equal(applied() - before, 1, 'CDP rule was not applied exactly once');
        await checkChunks(page, run, statuses, results.at(-2));
      } catch (error) {
        run.errors.push(error.message);
        await page.screenshot({ path: image('error'), scale: 'css' }).catch(() => {});
      }
      console.log(JSON.stringify(run));
    }
  } finally {
    await browser.close();
  }
}

export default async function review({ page, url, evidenceDir, prefabCompanionPort }) {
  assert.ok(prefabCompanionPort, 'Run against the revision’s owned Gallery with --direct');
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const results = [];
  await exercise(webkit, 'iPhone 13', url, evidenceDir, results);
  await exercise(chromium, 'Pixel 7', url, evidenceDir, results);
  writeFileSync(join(evidenceDir, 'mobile-entry.json'), JSON.stringify({ revision, results }, null, 2));
  assert.ok(results.every(run => !run.errors.length), 'Mobile entry failure; see stage history above');
  await desktopRecovery({ page, url, evidenceDir });
}
