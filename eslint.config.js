import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const browserNames = Object.fromEntries(
  [
    'window',
    'location',
    'history',
    'localStorage',
    'navigator',
    'matchMedia',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'requestIdleCallback',
    'getComputedStyle',
    'IntersectionObserver',
    'ResizeObserver',
    'MutationObserver',
    'CustomEvent',
    'Image',
    'innerHeight',
    'scrollY',
    'scrollTo',
    'addEventListener',
    'Buffer',
    'AbortSignal',
  ].map((name) => [name, 'readonly']),
);

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'coverage/**',
      '.dev-home/**',
      // The website: the original page's parts, and what Astro generates.
      '**/.astro/**',
      'apps/site/reference/**',
      // Working files of an EGM review; not in Git.
      'docs/changes/*/egm/**',
      // Other sessions' checkouts of this repository.
      '.claude/worktrees/**',
      // The development cycle kit's scripts keep the kit's own style.
      'scripts/check-docs.mjs',
      'scripts/egm-root.mjs',
      'scripts/check.mjs',
      'scripts/guard-wait.mjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        setImmediate: 'readonly',
        fetch: 'readonly',
        document: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // The website's scripts run in the browser; its checks run code in one.
    files: ['apps/site/{src/scripts,scripts,test}/**/*.{js,mjs}'],
    languageOptions: { globals: browserNames },
  },
);
