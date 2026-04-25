import js from '@eslint/js';
import globals from 'globals';

/** Shared rules applied to all linted files */
const sharedRules = {
  'semi': ['error', 'always'],
  'quotes': ['error', 'single', { avoidEscape: true }],
  'prefer-const': 'error',
  'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
  'eqeqeq': ['error', 'always'],
  'no-eval': 'error',
  'no-implied-eval': 'error',
};

export default [
  js.configs.recommended,

  /* ── Ignore build output ────────────────────────── */
  {
    ignores: ['dist/**', 'node_modules/**'],
  },

  /* ── ES-module scripts (popup) ──────────────────── */
  {
    files: ['script/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.webextensions,
      },
    },
    rules: {
      ...sharedRules,
      'no-var': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-implicit-globals': 'error',
      'guard-for-in': 'error',
    },
  },

  /* ── Jest tests ─────────────────────────────────── */
  {
    files: ['script/**/__tests__/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.jest,
      },
    },
    rules: {
      ...sharedRules,
      'no-var': 'error',
    },
  },

  /* ── Service worker (ES module) ─────────────────── */
  {
    files: ['service-worker.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.serviceworker,
        ...globals.webextensions,
      },
    },
    rules: {
      ...sharedRules,
      'no-var': 'off', // intentional in injected content scripts (run in page context)
      'no-console': 'off', // service worker uses console for logging
    },
  },
];
