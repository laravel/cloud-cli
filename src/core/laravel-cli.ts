import type { Hook } from '@oclif/core'
import type { Writable } from 'type-fest'

/**
 * The Laravel CLI runs Cloud as `laravel cloud`, with `LARAVEL_CLI` naming the running `laravel`.
 * Help, examples and suggestions then spell the command the way it was typed, and `--version` reads
 * the way the Laravel CLI parses it, its last word. Run as `cloud`, nothing changes.
 */
export const runByLaravelCli = (): boolean => Boolean(process.env.LARAVEL_CLI)

/** Declared in `package.json` under `oclif.hooks`, as `INIT` in `src/index.ts`. */
export const init: Hook.Init = async function ({ config }) {
  if (!runByLaravelCli()) {
    return
  }

  // oclif reads only `bin`'s fields here; the rest of `Config` stays as loaded.
  const loaded = config as Writable<typeof config, 'bin' | 'binAliases' | 'userAgent'>

  // oclif derives `CLOUD_*` variable names from `bin` and its aliases, so `cloud` stays one.
  loaded.binAliases = [...(config.binAliases ?? []), config.bin]
  loaded.bin = 'laravel cloud'
  loaded.userAgent = `Laravel Cloud ${config.version}`
}
