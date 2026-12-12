import js from '@eslint/js';
import globals from 'globals';
import security from 'eslint-plugin-security';

// Automated code review, part 1: style/bug rules + security rules (eval, unsafe regex, injection patterns...)
export default [
  { ignores: ['node_modules/**', 'coverage/**'] },
  js.configs.recommended,
  security.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: 'error',
      'no-console': 'warn',
    },
  },
];
