import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite-plus'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

export default defineConfig({
  pack: {
    // The init hook is an entry of its own, so oclif can load it before `--version` without
    // loading every command through `dist/index.js`.
    entry: { index: 'src/index.ts', 'laravel-cli': 'src/core/laravel-cli.ts' },
    format: ['esm'],
    platform: 'node',
    target: 'node22',
    treeshake: true,
    clean: true,
    dts: false,
    // package.json is `type: module`, so .js is already ESM — and oclif's `commands.target`
    // points at dist/index.js, its init hook at dist/laravel-cli.js.
    outExtensions: () => ({ js: '.js' }),
    // Homebrew installs with npm's `--min-release-age`, so a Baton published alongside a CLI
    // release can't be resolved for a day. Inlining it means npm never has to.
    deps: { alwaysBundle: [/^@laravel\/baton(\/|$)/] },
    // Sent to the API as `X-Cloud-Cli-Version`. Read from package.json here rather than imported,
    // which would bundle the whole oclif block into the CLI.
    define: { 'process.env.CLOUD_CLI_VERSION': JSON.stringify(version) },
  },

  fmt: {
    singleQuote: true,
    semi: false,
    printWidth: 100,
    trailingComma: 'all',
    // The release workflow writes this file in GitHub's release-note style, so formatting it
    // rewrites the latest release's bullets on the next PR.
    ignorePatterns: ['CHANGELOG.md'],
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
    },
  },

  test: {
    // Commands mutate process.env and stdout, and oclif's Config caches per process.
    pool: 'forks',
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    // The first feature test in each file loads oclif and every command cold. On a CI runner with
    // every fork starting at once that passes the 5s default, and the abandoned run then overlaps
    // the next test and clobbers its environment.
    testTimeout: 30_000,
    // A view's focus and selection are styles, not text, so a test can only see them in color.
    env: { FORCE_COLOR: '3' },
  },
})
