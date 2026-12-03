import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import fg from 'fast-glob';

export function lintDomain(root = process.cwd()) {
  return fg.sync('src/{front,back,backend}/**/*', { cwd: root, onlyFiles: true, dot: true, followSymbolicLinks: false }).flatMap(file => {
    const source = readFileSync(resolve(root, file), 'utf8');
    return [...source.matchAll(/siyuan/gi)].map(match => {
      const lines = source.slice(0, match.index).split('\n');
      return `${file}:${lines.length}:${lines.at(-1).length + 1}: Forbidden platform word "${match[0]}" in domain sources; use an injected adapter port.`;
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const errors = lintDomain();
  for (const error of errors) console.error(error);
  process.exitCode = errors.length ? 1 : 0;
}
