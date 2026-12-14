/**
 * Mutation testing. `pnpm run mutate:area <area>` runs one area with its own incremental report;
 * `pnpm run mutate` runs everything, which takes hours. Too slow for `verify`, so it runs weekly.
 */
export default {
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner', './tools/stryker-ignore-output.mjs'],
  vitest: { related: false, pool: 'forks' },
  mutate: ['src/**/*.ts', '!src/api/schema.ts', '!src/index.ts', '!src/ui/**'],
  ignorers: ['human-output'],
  // A mutant outside any function runs at import, so every test has to rerun to judge it.
  ignoreStatic: true,
  coverageAnalysis: 'perTest',
  incremental: true,
  // Also the full report: survivors are read from here.
  incrementalFile: 'reports/mutation/all.json',
  // No clear-text: it prints every survivor with its diff. Read them with `mutate:survivors`.
  reporters: ['progress'],
  concurrency: 4,
  timeoutMS: 60000,
}
