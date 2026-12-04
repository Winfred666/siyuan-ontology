import { builtinRules } from 'eslint/use-at-your-own-risk';
import tseslint from 'typescript-eslint';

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
            messages: { forbidden: 'Contracts must be comment-free exported types/interfaces. Keep the protocol minimal and self-explanatory.' },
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
  files: ['src/front/**/*.{ts,tsx}', 'src/back/**/*.ts', 'src/contracts/**/*.ts'],
  rules: {
    'no-restricted-imports': ['error', { patterns: ['siyuan', 'siyuan/*', '**/front_adapter/**', '**/back_adapter/**'] }],
    'no-restricted-globals': ['error', { name: 'fetch', message: 'Consume an injected semantic port.' }],
    'no-restricted-properties': ['error', { object: 'window', property: 'siyuan', message: 'Keep host access in the SiYuan adapters.' }],
  },
}, {
  files: ['src/contracts/**/*.*'],
  languageOptions: { parser: tseslint.parser },
  rules: {
    'local/line-comments': 'off',
    'local/no-comments': 'error',
    'local/max-lines': 'off',
    'max-lines': ['error', { max: 60, skipBlankLines: true }],
    'no-restricted-syntax': ['error', {
      selector: 'Program > :not(ImportDeclaration):not(ExportNamedDeclaration)',
      message: 'Contracts contain only export type/interface declarations and type-only imports. Keep them minimal; no runtime code or custom framework.',
    }, {
      selector: "ImportDeclaration[importKind!='type']",
      message: 'Use import type in contracts; runtime dependencies belong to consumers.',
    }, {
      selector: "ExportNamedDeclaration:not([declaration.type='TSTypeAliasDeclaration']):not([declaration.type='TSInterfaceDeclaration'])",
      message: 'Only export type/interface declarations belong in contracts; no runtime values, enums, namespaces, classes or re-export wrappers.',
    }],
  },
}];
