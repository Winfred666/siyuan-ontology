import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import fg from 'fast-glob';
import ts from 'typescript';

export const prefabImports = String.raw`(?:@(?:openuidev|codemirror|lezer|uiw)/.+|@base-ui/react(?:/.+)?|lucide-react|react-arborist|react(?:/.+)?|zod(?:/v4)?|\./[\w.-]+|(?:\.\./|@/|src/)(?:contracts|frontend_core)/.+)`;

function lintPrefabs(root) {
  const allowed = new RegExp(`^${prefabImports}$`);
  return fg.sync('src/frontend_prefabs/**/*.{ts,tsx}', { cwd: root }).flatMap(file => {
    const source = readFileSync(resolve(root, file), 'utf8');
    const errors = [];
    if (file.slice('src/frontend_prefabs/'.length).includes('/')) errors.push(`${file}: Runtime prefab entries must be flat.`);
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
        : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === 'require') ? node.arguments[0] : undefined;
      if (specifier && ts.isStringLiteralLike(specifier) && (!allowed.test(specifier.text) || specifier.text.split(/[./\\]/).some(part => ['siyuan', 'frontend', 'backend', 'backend_core', 'exec_provider'].includes(part)))) {
        errors.push(`${file}: Forbidden prefab import "${specifier.text}"; use prefab-local code, shared contexts or contracts.`);
      }
      if (ts.isIdentifier(node) && node.text === 'fetch') errors.push(`${file}: fetch is forbidden in prefab entries; use the injected host.`);
      const member = ts.isPropertyAccessExpression(node) ? node.name.text
        : ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) ? node.argumentExpression.text : '';
      const target = member && node.expression.getText(tree);
      if ((target === 'window' && member === 'siyuan') || (['window', 'globalThis'].includes(target) && member === 'fetch')) {
        errors.push(`${file}: Native/network globals are forbidden in prefab entries.`);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
    return errors;
  });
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
