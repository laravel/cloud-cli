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
    ignorePatterns: ['dist/**', 'src/api/schema.d.ts', 'openapi/cloud-api.normalized.json'],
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
    },
  },

  test: {
    // Commands mutate process.env and stdout, and oclif's Config caches per process.
    pool: 'forks',
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    setupFiles: ['test/setup.ts'],
  },
})
