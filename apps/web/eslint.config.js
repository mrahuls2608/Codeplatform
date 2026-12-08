// @ts-check
import path from 'node:path';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import tseslint from 'typescript-eslint';

const appRoot = import.meta.dirname;

/**
 * Each app is hosted on its own (docs/decisions.md, D-19), so no file may import
 * anything outside this app's folder, not even by a relative path. The API is
 * reached over HTTP with types generated from its openapi.json.
 * @type {import('eslint').Rule.RuleModule}
 */
const staysInsideApp = {
  meta: {
    type: 'problem',
    messages: {
      outside: "'{{source}}' is outside apps/web. Apps talk to each other over HTTP only.",
    },
    schema: [],
  },
  create(context) {
    /** @param {any} node */
    const check = (node) => {
      const source = node.source?.value;
      if (typeof source !== 'string' || !source.startsWith('.')) return;
      const target = path.resolve(path.dirname(context.filename), source);
      if (target !== appRoot && !target.startsWith(appRoot + path.sep)) {
        context.report({ node: node.source, messageId: 'outside', data: { source } });
      }
    };
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};

export default tseslint.config(
  {
    ignores: [
      '.next',
      'node_modules',
      'next-env.d.ts',
      'playwright-report',
      'test-results',
      'src/lib/api-types.ts',
    ],
  },
  ...nextVitals,
  ...nextTypescript,
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: appRoot },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    plugins: { app: { rules: { 'stays-inside-app': staysInsideApp } } },
    rules: {
      'app/stays-inside-app': 'error',
      'no-console': 'error',
    },
  },
);
