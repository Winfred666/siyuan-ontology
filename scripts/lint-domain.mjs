import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import fg from 'fast-glob';
import ts from 'typescript';

import { lintPrefabSource } from '../src/backend/siyuan/prefab-validation.ts';
export { prefabImports } from '../src/backend/siyuan/prefab-validation.ts';

function lintPrefabs(root) {
  return fg.sync('src/frontend_prefabs/**/*.{ts,tsx}', { cwd: root }).flatMap(file =>
    lintPrefabSource(file.slice('src/frontend_prefabs/'.length), readFileSync(resolve(root, file), 'utf8')));
}

export function lintDomain(root = process.cwd()) {
  const errors = fg.sync('src/{frontend_core,backend_core,exec_provider}/**/*', { cwd: root, onlyFiles: true, dot: true, followSymbolicLinks: false }).flatMap(file => {
    const source = readFileSync(resolve(root, file), 'utf8');
    const words = [...source.matchAll(/siyuan/gi)].map(match => {
      const lines = source.slice(0, match.index).split('\n');
      return `${file}:${lines.length}:${lines.at(-1).length + 1}: Forbidden platform word "${match[0]}" in domain sources; keep cores and execution host-agnostic.`;
    });
    const imports = file.endsWith('.py')
      ? [...source.matchAll(/^\s*(?:from\s+([.\w]+)\s+import\b|import\s+([^\n#]+))/gm)]
        .flatMap(match => match[1] ? [match[1]] : match[2].split(',').map(part => part.trim().split(/\s/)[0]))
      : ts.preProcessFile(source, true, true).importedFiles.map(imported => imported.fileName);
    const native = imports.filter(name => {
      const parts = name.split(/[./\\]/);
      return (file.endsWith('.py') ? parts : parts.slice(0, -1)).some(part => ['frontend', 'backend', 'frontend_prefabs'].includes(part));
    })
      .map(name => `${file}: Forbidden native import "${name}"; import cores or shared contracts directly.`);
    return [...words, ...native];
  });
  return [...errors, ...lintPrefabs(root)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const errors = lintDomain();
  for (const error of errors) console.error(error);
  process.exitCode = errors.length ? 1 : 0;
}
