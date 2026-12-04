import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeProperties, viewDocument } from '../scripts/migrate_okf.mjs';

test('scalar metadata uses native names while structured configuration has one YAML owner', () => {
  assert.deepEqual(nativeProperties('---\ntype: software\nokf_version: "0.3"\ncapability_params:\n  cwd: /workspace\n---'), {
    attrs: { 'custom-type': 'software', 'custom-okf-version': '0.3' },
    structured: { capability_params: { cwd: '/workspace' } },
  });
  assert.equal(nativeProperties('ordinary code'), null);
  assert.throws(() => nativeProperties('---\ntype: entity\ncapability_params:w\n  cwd: /workspace\n---'));
});

test('view import moves saved relationships out of metadata and preserves A2UI components', () => {
  const component = { id: 'root', component: 'Markdown', path: 'resource/tool.md' };
  const view = viewDocument(JSON.stringify({ version: '1.0', createSurface: {
    surfaceId: 'view', components: [component],
    metadata: { extensions: { okf: { links: ['peer.a2ui.json'], md_path: 'resource/tool.md', type: 'software' } } },
  } }));
  assert.deepEqual(view.links, ['peer.a2ui.json']);
  assert.deepEqual(view.notes, ['resource/tool.md']);
  assert.equal(view.nodeType, 'software');
  const messages = JSON.parse(view.markdown.slice('```json\n'.length, -'\n```\n'.length));
  assert.deepEqual(messages[0].createSurface.components, [component]);
  assert.deepEqual(messages[0].createSurface.metadata.extensions.okf, { type: 'software' });
});
