import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { build, loadConfigFromFile } from 'vite';

test('the plugin entry exports a separate, plugin-local D2 browser asset URL', async () => {
  const { config } = await loadConfigFromFile({ command: 'build', mode: 'production' });
  const [{ output }] = await build({
    ...config,
    configFile: false,
    build: { ...config.build, write: false },
    plugins: [{
      name: 'd2-url-fixture',
      load(id) {
        if (id === config.build.lib.entry) return 'export { default } from "@d2lang/d2?no-inline&url";';
      },
    }],
  });
  assert.equal(output.length, 2);
  const entry = output.find(file => file.type === 'chunk');
  const asset = output.find(file => file.type === 'asset');
  assert.equal(entry.fileName, 'index.js');
  assert.equal(asset.fileName, 'asset/d2.js');
  assert.ok(Buffer.from(asset.source).equals(readFileSync('node_modules/@d2lang/d2/dist/browser/index.js')));
  const module = {};
  runInNewContext(entry.code, { module });
  assert.equal(module.exports, `/plugins/ontology/${asset.fileName}`);
});
