import { defineConfig } from 'vite-plus'

export default defineConfig({
  pack: {
    entry: ['src/index.ts'],
    format: ['esm'],
    platform: 'node',
    target: 'node22',
    treeshake: true,
    clean: true,
    dts: false,
    // package.json is `type: module`, so .js is already ESM — and oclif's `commands.target`
    // points at dist/index.js.
    outExtensions: () => ({ js: '.js' }),
  },

  fmt: {
    singleQuote: true,
    semi: false,
    printWidth: 100,
    trailingComma: 'all',
  },

  lint: {
    ignorePatterns: ['dist/**', 'src/api/schema.ts', 'openapi/cloud-api.normalized.json'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    jsPlugins: ['./tools/oxlint-plugin-house-style.js'],
    rules: {
      // Never an inline `if` — braces always.
      curly: 'error',
      // Blank lines around declarations, control flow and returns. oxlint has no
      // padding-line-between-statements, so this is a local plugin.
      'house-style/padded-statements': 'error',
      // Ink's `Text` prints API strings raw; ours strips what a terminal would act on.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'ink',
              importNames: ['Text'],
              message: 'Import Text from src/ui/components/Text.tsx, which cleans API strings.',
            },
          ],
        },
      ],
    },
  },

  test: {
    // Commands mutate process.env and stdout, and oclif's Config caches per process.
    pool: 'forks',
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    setupFiles: ['test/setup.ts'],
  },
})
