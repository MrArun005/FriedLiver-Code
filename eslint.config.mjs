import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // vscode/ is the fetched upstream source; VSCode-*/ and installers/ are build output.
  { ignores: ['**/dist/', '**/media/dist/', 'node_modules/', 'vscode/', 'VSCode-*/', 'installers/', '.cache/', '**/.vscode-test/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.mjs'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly', setTimeout: 'readonly', Buffer: 'readonly', URL: 'readonly' } },
  },
  {
    // Playwright scripts run some code inside the app window.
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { window: 'readonly', document: 'readonly' } },
  },
  {
    // The workbench harness's test-only extension (CommonJS, loaded by the extension host).
    files: ['test/workbench-harness/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: { require: 'readonly', exports: 'writable', Buffer: 'readonly', setInterval: 'readonly', clearInterval: 'readonly' } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // Electron main-process scripts (CommonJS), like the downloads probe.
    files: ['scripts/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { require: 'readonly', process: 'readonly', console: 'readonly', setTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly' } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // The cross-platform Companion (Electron, CommonJS): main process, preload, window scripts and its tests.
    files: ['companion-cross/**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: Object.fromEntries(['require', 'module', 'exports', '__dirname', '__filename', 'process', 'console', 'Buffer', 'URL', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'window', 'document', 'navigator', 'fetch', 'Response', 'AbortSignal', 'requestAnimationFrame', 'cancelAnimationFrame', 'Image', 'localStorage', 'performance'].map(name => [name, 'readonly'])),
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
);
