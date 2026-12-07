import { copyFileSync, cpSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function copyRuntime(root = process.cwd()) {
  const output = join(root, 'dist/runtime');
  mkdirSync(output, { recursive: true });
  for (const name of ['pyproject.toml', 'uv.lock', '.python-version']) {
    copyFileSync(join(root, 'scripts/runtime', name), join(output, name));
  }
  for (const name of ['exec_provider', 'cli']) {
    const source = join(root, 'src', name);
    if (name === 'cli' && !existsSync(source)) continue;
    cpSync(source, join(output, name), {
      recursive: true,
      filter: path => basename(path) !== '__pycache__' && (statSync(path).isDirectory() || path.endsWith('.py')),
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  copyRuntime();
}
