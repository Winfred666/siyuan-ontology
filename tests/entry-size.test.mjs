import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import { build, loadConfigFromFile } from 'vite';

test('loadPetals entry stays under 650 kB gzip with plugin-local OpenUI extras', async t => {
  process.env.NODE_ENV = 'production';
  process.env.VITE_BUILD_TARGET = 'app';
  const { config } = await loadConfigFromFile({ command: 'build', mode: 'production' });
  const [{ output }] = await build({
    ...config,
    configFile: false,
    logLevel: 'error',
    plugins: config.plugins.filter(plugin => plugin.name !== 'vite-plugin-yaml-i18n'),
    build: { ...config.build, write: false },
  });
  const entry = output.find(file => file.fileName === 'index.js');
  const bytes = gzipSync(entry.code).byteLength;
  t.diagnostic(`index.js: ${Buffer.byteLength(entry.code)} bytes, ${bytes} gzip`);
  assert.ok(bytes < 650_000, `index.js is ${bytes} bytes gzip; leave room for the kernel in the 30 s mobile transfer`);
  for (const name of ['icons', 'katex', 'prism']) {
    const asset = output.find(file => file.fileName.startsWith('asset/optional-' + name + '-'));
    assert.ok(asset && entry.code.includes('/plugins/ontology/' + asset.fileName), `Missing packaged ${name}`);
  }
});
