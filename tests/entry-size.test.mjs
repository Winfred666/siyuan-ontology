import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { build, loadConfigFromFile } from 'vite';

async function compile(target) {
  process.env.NODE_ENV = 'production';
  process.env.VITE_BUILD_TARGET = target;
  const { config } = await loadConfigFromFile({ command: 'build', mode: 'production' });
  const [{ output }] = await build({
    ...config,
    configFile: false,
    logLevel: 'error',
    plugins: config.plugins.filter(plugin => plugin.name !== 'vite-plugin-yaml-i18n'),
    build: { ...config.build, write: false, rollupOptions: { ...config.build.rollupOptions, plugins: [] } },
  });
  return Object.fromEntries(output.map(file => [file.fileName, file]));
}

test('mobile bootstrap, kernel and startup imports fit the slow-link budget', async t => {
  const app = await compile('app');
  const kernel = await compile('kernel');
  const js = app['index.js'].source;
  const css = app['index.css'].source;
  const server = kernel['kernel.js'].code;
  const post = gzipSync(JSON.stringify({ js, css, kernel: { js: server } })).length;
  const ui = Object.values(app).find(file => file.isEntry);
  assert.ok(js.includes('/plugins/ontology/' + ui.fileName));
  const startup = new Set();
  function size(file) {
    if (startup.has(file)) return 0;
    startup.add(file);
    return gzipSync(file.code).length + file.imports.reduce((total, name) => total + size(app[name]), 0);
  }
  const total = post + size(ui);
  t.diagnostic('gzip bytes: loadPetals inputs ' + post + ', including cold startup imports ' + total);
  assert.ok(post < 150_000 && total < 200_000, 'Keep mandatory transfers under five seconds at 320 kbps');
  const assets = Object.keys({ ...app, ...kernel }).filter(name => name !== 'index.js' && name !== 'index.css' && name !== 'kernel.js');
  assert.ok(assets.length <= 10, 'Bundle optional features in coarse chunks');
  for (const name of assets) assert.match(name, /^asset\/[\w-]+-[\w-]{8}\.js$/);
  const backend = Object.keys(kernel).find(name => name.startsWith('asset/kernel-'));
  assert.ok(backend && server.includes('./' + backend), 'The kernel must load its packaged code locally');
  const react = Object.values(app).filter(file => file.moduleIds?.some(id => /\/node_modules\/react(-dom)?\//.test(id)));
  assert.deepEqual(react.map(file => file.fileName), [ui.fileName], 'All renderers must share one React runtime');
  for (const id of ['@xyflow/react', '@openuidev/react-ui']) {
    const feature = Object.values(app).find(file => file.moduleIds?.some(path => path.includes('/node_modules/' + id + '/')));
    assert.ok(feature && !startup.has(feature), id + ' must not be needed at launch');
  }
  for (const [prefix, file] of [['d2', 'index'], ['worker', 'worker']]) {
    const path = assets.find(name => name.startsWith('asset/' + prefix + '-'));
    assert.ok(path && ui.code.includes('/plugins/ontology/' + path), 'Missing local D2 ' + file);
    assert.ok(Buffer.from(app[path].source).equals(readFileSync('node_modules/@d2lang/d2/dist/browser/' + file + '.js')));
  }
});
