import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const chunks = /\/plugins\/ontology\/asset\/(openui|d2)-[\w-]+\.js$/;
const scenes = [
  ['openui', 'Library - Tabs accordion and steps'],
  ['d2', 'Flow diagram'],
];

async function openNote(page, title) {
  const tree = page.locator('.file-tree:visible').first();
  await tree.locator('li.file-tree__row:visible').first().waitFor();
  const folder = tree.locator('li[data-type="navigation-root"]').filter({ hasText: 'Full Feature Gallery' });
  if (await folder.count() && await folder.getAttribute('aria-expanded') === 'false') await folder.locator('.b3-list-item__toggle').click();
  const item = tree.locator('li').getByText(title, { exact: true }).first();
  if (!await item.count()) {
    await tree.hover();
    for (const delta of [-1500, 285, 285, 285, 285, 285, 285]) {
      await page.mouse.wheel(0, delta);
      if (await item.waitFor({ state: 'attached', timeout: 300 }).then(() => true, () => false)) break;
    }
  }
  await item.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await item.hover();
  await item.click({ position: { x: 10, y: 10 } });
  const current = page.locator('.layout-tab-bar .item--focus:visible').filter({ hasText: title });
  await current.waitFor();
  return async () => {
    await current.locator('.item__close').click();
    await current.waitFor({ state: 'hidden' });
  };
}

async function capture(page, element, path) {
  await page.mouse.move(0, 0);
  const bounds = await element.evaluate(el => el.closest('.ontology-card-tab, .protyle').getBoundingClientRect().toJSON());
  await page.screenshot({ path, scale: 'css', clip: { x: bounds.x, width: bounds.width, y: 0, height: 680 } });
}

export async function desktopRecovery({ page, url, evidenceDir }) {
  page.setDefaultTimeout(12_000);
  const blocked = new Set(scenes.map(([name]) => name));
  const failures = [];
  const results = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(chunks, route => {
    const name = chunks.exec(route.request().url())[1];
    if (!blocked.has(name)) return route.continue();
    failures.push(name);
    return route.abort('failed');
  });
  await page.addLocatorHandler(page.locator('.b3-dialog:has([data-ontology-setup])'), () => page.keyboard.press('Escape'));
  const response = await page.goto(url);
  assert.equal(new URL(response.url()).pathname, '/stage/build/desktop/');
  await page.waitForFunction(() => window.siyuan?.isReady && !document.getElementById('loading'));
  await page.locator('#barSearch').click({ trial: true });
  const timeOrigin = await page.evaluate(() => performance.timeOrigin);
  const image = name => join(evidenceDir, 'desktop-' + name + '.png');
  for (const [name, title] of scenes) {
    const inline = page.locator('.protyle-wysiwyg:visible .ontology-' + name + '-inline:visible').first();
    const close = await openNote(page, title);
    await inline.getByRole('alert').first().waitFor();
    assert.ok(failures.includes(name), 'No failed ' + name + ' request');
    await capture(page, inline, image(name + '-failed'));
    await close();
    await inline.waitFor({ state: 'hidden' });
    blocked.delete(name);
    const [asset, closeAgain] = await Promise.all([
      page.waitForResponse(r => chunks.exec(r.url())?.[1] === name && r.status() === 200),
      openNote(page, title),
    ]);
    const rendered = root => name === 'openui' ? root.getByText('First tab content', { exact: true })
      : root.locator('svg[data-d2-version]').filter({ hasText: 'Output' });
    const dock = page.locator('.ontology-canvas-dock:visible');
    const node = dock.locator('.react-flow__node').filter({ hasText: title }).first();
    await rendered(inline).waitFor();
    await rendered(node).waitFor();
    assert.equal(await page.evaluate(() => performance.timeOrigin), timeOrigin);
    assert.equal(await inline.getByRole('alert').count(), 0);
    await capture(page, inline, image(name + '-recovered'));
    await dock.screenshot({ path: image(name + '-canvas'), scale: 'css' });
    if (name === 'openui') {
      await inline.hover();
      await inline.getByRole('button', { name: 'Open in tab' }).click();
      const card = page.locator('.ontology-card-tab:visible .ontology-card-view .ontology-openui-content');
      await card.getByText('First tab content', { exact: true }).waitFor();
      await capture(page, card, image('openui-tab'));
      await page.locator('.layout-tab-bar .item--focus:visible .item__close').click();
      await rendered(inline).waitFor();
    }
    results.push({ name, title, failed: true, reopened: true, reloaded: false, status: asset.status(),
      path: new URL(asset.url()).pathname, bytes: (await asset.request().sizes()).responseBodySize });
    await closeAgain();
  }
  console.log(JSON.stringify({ desktop: results, errors }));
  writeFileSync(join(evidenceDir, 'desktop.json'), JSON.stringify({ results, errors }, null, 2));
  assert.deepEqual(errors, []);
}
