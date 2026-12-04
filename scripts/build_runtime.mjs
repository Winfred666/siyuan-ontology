import { copyFileSync, cpSync, mkdirSync, statSync } from 'node:fs';
import { basename } from 'node:path';

mkdirSync('dist/runtime', { recursive: true });
for (const name of ['pyproject.toml', 'uv.lock', '.python-version']) {
  copyFileSync(`scripts/runtime/${name}`, `dist/runtime/${name}`);
}
cpSync('src/back', 'dist/runtime/back', {
  recursive: true,
  filter: path => basename(path) !== '__pycache__' && (statSync(path).isDirectory() || path.endsWith('.py')),
});
