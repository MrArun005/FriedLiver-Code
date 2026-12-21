import root from '../../eslint.config.mjs';

// ESLint looks up the nearest config per file, so this folder repeats the
// app's rules and skips its own build output.
export default [
  { ignores: ['dist/', 'media/dist/', 'node_modules/', '.vscode-test/', 'test/.release-*.cjs'] },
  ...root,
  {
    // JXA (osascript -l JavaScript) that release-check.yml runs on macOS: run() is what osascript calls.
    files: ['test/release/*.js'],
    languageOptions: { sourceType: 'script', globals: { Application: 'readonly' } },
    rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^run$' }] },
  },
];
