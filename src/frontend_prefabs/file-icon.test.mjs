import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveIcon as icon } from './material-icons.mts';

test('Material icons prefer exact names, then compound extensions, and reflect folder state', () => {
  assert.equal(icon('app/package.json'), 'nodejs.svg');
  assert.equal(icon('types/DATA.D.TS'), 'typescript-def.svg');
  assert.equal(icon('src', 'closed'), 'folder-src.svg');
  assert.equal(icon('src', 'open'), 'folder-src-open.svg');
});
