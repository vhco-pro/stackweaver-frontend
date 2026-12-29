// Copyright (c) 2025 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

// The syntax bans every file carries (see the rules at the end of the list).
const RESTRICTED_SYNTAX = [
  {
    selector: ':matches(ImportExpression, ImportDeclaration)[source.value=/^shiki(\\/(bundle\\/.+|wasm|engine\\/oniguruma))?$/]',
    message: "Import the highlighter from '@/lib/highlighter'. The 'shiki' entry needs WebAssembly, which the production Content Security Policy blocks, so it only appears to work on the dev stack.",
  }, {
    selector: 'ExpressionStatement > CallExpression[callee.name="useQuery"]',
    message: "This query's result is discarded, so it can only work by setting state inside queryFn, which a cached remount never runs. Return the data from queryFn and render from the query's `data`.",
  }, {
    selector: 'VariableDeclarator[init.callee.name="useQuery"] > ObjectPattern:not(:has(> Property[key.name="data"]))',
    message: "This query's `data` is never read, so it can only work by setting state inside queryFn, which a cached remount never runs. Return the data from queryFn and render from the query's `data`.",
  }, {
    // A caught error is `unknown`, so a cast can claim any shape and the compiler believes it.
    selector: ':matches(TSAsExpression > TSTypeLiteral, TSAsExpression > TSIntersectionType > TSTypeLiteral) > TSPropertySignature[key.name="response"], BinaryExpression[operator="in"][left.value="response"]',
    message: "The API client's errors have no `response`. Read the server's reason with apiErrorDetail and the status with hasStatus, both from '@/lib/apiError'.",
  },
]

// The modules that may import 'sonner' (see the toast rule at the end).
const SONNER_ALLOWED = ['src/lib/toast.tsx', 'src/components/ui/toast-card.tsx', 'src/components/ui/toaster.tsx', 'src/pages/Dev/ToastLab.tsx', 'src/pages/Dev/toastLab/**']

export default [
  { ignores: ['dist', '.public-build'] },
  { files: ['scripts/**/*.mjs', 'tests/**/*.mjs'], languageOptions: { globals: globals.node } },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // Type-aware linting for TypeScript files (catches build errors)
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: ['**/*.{ts,tsx}'],
  })),
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        project: ['./tsconfig.app.json', './tsconfig.node.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // eslint-plugin-react-hooks v7.1 enables the React Compiler rule set in its
      // `recommended` config. These flag legitimate-but-non-ideal existing patterns
      // (setState in effects, ref access during render, mutation, etc.) across the
      // codebase. Set to 'warn' during incremental migration so they're visible
      // without blocking CI - mirrors the `no-restricted-imports` useEffect ban below.
      // Track remediation in docs/internal/analysis/react-compiler-lint-migration.md.
      // Remediated to zero (#360) - promoted to error to prevent regressions.
      'react-hooks/set-state-in-effect': 'error',
      // Remediated to zero (#360) - promoted to error to prevent regressions.
      'react-hooks/refs': 'error',
      // Remediated to zero (#360) - promoted to error to prevent regressions.
      'react-hooks/immutability': 'error',
      // Remediated to zero (#360) - promoted to error to prevent regressions.
      'react-hooks/purity': 'error',
      'react-hooks/preserve-manual-memoization': 'error',
      'react-hooks/static-components': 'error',
      // Remediated to zero (#360) - promoted to error to prevent regressions.
      'react-refresh/only-export-components': [
        'error',
        { allowConstantExport: true },
      ],
      // Ban direct useEffect imports - use useMountEffect() or React Query instead
      // Set to 'warn' during migration; upgrade to 'error' after Phase 3 (data-fetching migration)
      // See docs/internal/analysis/useeffect-audit-and-ban-proposal.md
      'no-restricted-imports': ['warn', {
        paths: [{
          name: 'react',
          importNames: ['useEffect'],
          message: 'Direct useEffect is banned. Use useMountEffect() from @/hooks/useMountEffect for mount effects, or React Query for data fetching. See docs/internal/analysis/useeffect-audit-and-ban-proposal.md',
        }],
      }],
    },
  },
  // Disable unsafe-* rules for JSON:API utility files and API client which work with dynamic JSON:API structures
  // These files intentionally use 'any' to handle the dynamic nature of JSON:API attributes
  {
    files: ['**/api/client.ts', '**/utils/jsonapi.ts', '**/utils/ansible-jsonapi.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },
  // Relax type-safety rules for test files - test assertions on `any`-returning utilities (flattenResource, etc.)
  {
    files: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      'no-restricted-imports': 'off',
    },
  },
  // Allow require() in config files (tailwind.config.js needs it for Tailwind plugins)
  {
    files: ['**/*.config.js', '**/*.config.cjs'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'no-undef': 'off',
    },
  },
  // Allow direct useEffect in hooks, contexts, animation primitives, shadcn/ui, and
  // components that legitimately need useEffect for DOM manipulation (scroll, animation,
  // terminal rendering, mermaid diagrams, etc.)
  {
    files: [
      '**/hooks/**', '**/contexts/**', '**/animate-ui/**', '**/components/ui/**',
      '**/lib/get-strict-context.tsx', '**/types/**',
      '**/components/runs/**',          // Terminal output, collapsible sections, phase animations
      '**/components/docs/**',          // Mermaid diagrams, scroll spy, code explorer async loading
      '**/components/layout/**',        // Responsive sidebar
      '**/components/notifications/**', // Auto-dismiss timer
    ],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
  // One highlighter (#870). The `shiki` package entry, its bundles and its Oniguruma engine
  // highlight with WebAssembly, which the production CSP forbids: a direct import works on the
  // dev stack and silently renders plain text on every real deployment. A syntax selector rather
  // than `no-restricted-imports`, because that rule does not see dynamic import(), which is how
  // every call site loads the highlighter. Last in the list so no override above switches it off.
  //
  // A query that is not read (#896). A `useQuery` whose `data` nobody takes can only do its work
  // by writing component state from inside `queryFn`, and that state lives in the instance that
  // ran the fetch: the cache holds nothing useful, so a second mount inside the stale window
  // fetches nothing and renders empty. The job templates list did exactly that after a launch and
  // the Back button. The two selectors are the two shapes it took: the call as a bare statement,
  // and a destructuring that takes `isLoading` or `refetch` and leaves `data`. Return the data
  // from `queryFn` and render from it; change it through `queryClient.setQueryData` or
  // `invalidateQueries`.
  //
  // One toast API. Pages raise toasts through `toast` from '@/lib/toast', which keeps Classic on
  // Sonner unchanged and draws the Modern style's ToastCard in the user's toast style; a direct
  // 'sonner' import would skip both. Only the toast modules and the dev toast lab import it.
  {
    files: ['**/*.{ts,tsx}'],
    ignores: SONNER_ALLOWED,
    rules: {
      'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX, {
        selector: ':matches(ImportExpression, ImportDeclaration)[source.value="sonner"]',
        message: "Import `toast` from '@/lib/toast'. It keeps the Classic style on Sonner exactly and draws the Modern style's toast; a direct 'sonner' import skips both.",
      }],
    },
  },
  {
    files: SONNER_ALLOWED,
    rules: {
      'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX],
    },
  },
]
