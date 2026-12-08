import { builtinRules } from 'eslint/use-at-your-own-risk';
import tseslint from 'typescript-eslint';
import { prefabImports } from './scripts/lint-domain.mjs';

const maxLines = builtinRules.get('max-lines');
const lineLimit = max => ['error', { max, skipBlankLines: true, skipComments: true }];
const scripts = '{js,cjs,mjs,jsx,ts,tsx,cts,mts}';

export default [{
  ignores: ['.agents/', 'node_modules/', 'dist/', 'dev/', 'public/', '**/.venv/**', '**/.ruff_cache/**', '**/__pycache__/**'],
}, {
  linterOptions: { noInlineConfig: true },
  plugins: {
    local: {
      rules: {
        'max-lines': {
          ...maxLines,
          meta: {
            ...maxLines.meta,
            messages: {
              exceed: 'File exceeds line limit. Split into shared and cohesive sub-modules with NO glue code instead of compacting code or disabling lint.',
            },
          },
        },
        'no-comments': {
          meta: {
            schema: [],
            messages: { forbidden: 'Contracts must be comment-free cross-boundary types and Zod schemas. Keep the protocol minimal and self-explanatory.' },
          },
          create(context) {
            return {
              Program() {
                for (const comment of context.sourceCode.getAllComments()) {
                  context.report({ loc: comment.loc, messageId: 'forbidden' });
                }
              },
            };
          },
        },
        'line-comments': {
          meta: {
            type: 'suggestion',
            schema: [],
            messages: { followUp: 'Keep code self-explanatory; use // TODO only for follow-ups.' },
          },
          create(context) {
            return {
              Program() {
                for (const comment of context.sourceCode.getAllComments()) {
                  if (comment.type === 'Line' && !comment.value.trimStart().startsWith('TODO:')) {
                    context.report({ loc: comment.loc, messageId: 'followUp' });
                  }
                }
              },
            };
          },
        },
      },
    },
  },
}, {
  files: ['**/*.{ts,tsx,cts,mts}'],
  languageOptions: { parser: tseslint.parser },
}, {
  files: ['**/*.ts'],
  rules: { 'local/max-lines': lineLimit(300) },
}, {
  files: ['**/*.tsx'],
  rules: { 'local/max-lines': lineLimit(400) },
}, {
  files: [
    '**/*.mjs',
    `**/*.{test,spec}.${scripts}`,
    `**/{test,tests,__tests__,spec,specs,__specs__}/**/*.${scripts}`,
  ],
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  rules: { 'local/max-lines': lineLimit(500) },
}, {
  files: ['src/**/*.ts', 'src/**/*.tsx'],
  languageOptions: {
    parserOptions: { projectService: true },
  },
  plugins: { '@typescript-eslint': tseslint.plugin },
  rules: {
    'local/line-comments': 'error',
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/no-unsafe-assignment': 'error',
    '@typescript-eslint/no-unsafe-return': 'error',
    '@typescript-eslint/ban-ts-comment': ['error', {
      'ts-ignore': true,
      'ts-expect-error': true,
      'ts-nocheck': true,
    }],
  },
}, {
  files: ['src/{frontend_core,backend_core,exec_provider}/**/*.{js,mjs,cjs,jsx,ts,tsx}', 'src/contracts/**/*.ts'],
  rules: {
    'no-restricted-imports': ['error', { patterns: ['siyuan', 'siyuan/*', '**/frontend/**', '**/backend/**', '**/frontend_prefabs/**'] }],
    'no-restricted-globals': ['error', { name: 'fetch', message: 'Consume an injected semantic port.' }],
    'no-restricted-properties': ['error', { object: 'window', property: 'siyuan', message: 'Keep host access in the native frontend/backend.' }],
  },
}, {
  files: ['src/frontend_prefabs/**/*.{ts,tsx}'],
  rules: {
    'no-restricted-imports': ['error', { patterns: [{ regex: `^(?!${prefabImports}$)`, message: 'Use prefab-local modules, mature UI libraries, contracts or frontend_core only.' }, { group: ['siyuan', 'siyuan/*', '**/frontend/**', '**/backend/**', '**/backend_core/**', '**/exec_provider/**'], message: 'Use the injected runtime host, never platform or execution implementations.' }] }],
    'no-restricted-globals': ['error', { name: 'fetch', message: 'Use the injected runtime host.' }],
    'no-restricted-properties': ['error', { object: 'window', property: 'siyuan' }, { object: 'window', property: 'fetch' }, { object: 'globalThis', property: 'fetch' }],
  },
}, {
  files: ['src/contracts/**/*.*'],
  languageOptions: { parser: tseslint.parser },
  rules: {
    'no-restricted-imports': ['error', { patterns: ['siyuan', 'siyuan/*', '**/frontend/**', '**/backend/**', '**/*_core/**', '**/frontend_prefabs/**'] }],
    'local/line-comments': 'off',
    'local/no-comments': 'error',
    'local/max-lines': 'off',
    'max-lines': ['error', { max: 60, skipBlankLines: true }],
    'no-restricted-syntax': ['error', {
      selector: 'Program > :not(ImportDeclaration):not(ExportNamedDeclaration)',
      message: 'Contracts contain cross-boundary types/interfaces and exported Zod schemas, never helper wrappers.',
    }, {
      selector: "ImportDeclaration[importKind!='type']:not([source.value='zod']):not([source.value='zod/v4'])",
      message: 'Only Zod is a runtime dependency of contracts; use import type for shared types.',
    }, {
      selector: "ExportNamedDeclaration:not([declaration.type='TSTypeAliasDeclaration']):not([declaration.type='TSInterfaceDeclaration']):not([declaration.type='VariableDeclaration'])",
      message: 'Export only cross-boundary types/interfaces or const Zod schemas; no helpers or re-export wrappers.',
    }, {
      selector: "ExportNamedDeclaration > VariableDeclaration[kind!='const'], VariableDeclarator:not([init.type='CallExpression'])",
      message: 'Runtime exports in contracts must be const Zod schemas.',
    }],
  },
}];
