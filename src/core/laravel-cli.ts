import type { Hook } from '@oclif/core'
import type { Writable } from 'type-fest'

/*
 * The Laravel CLI runs Cloud as `laravel cloud`, with `LARAVEL_CLI` naming the running `laravel`.
 * Help, examples and suggestions then spell the command the way it was typed, and `--version` reads
 * the way the Laravel CLI parses it, its last word. Run as `cloud`, nothing changes.
 *
 * This file is its own entry in the build, `dist/laravel-cli.js`, which `oclif.hooks.init` points
 * at: oclif loads the hook before it prints `--version`, and `dist/index.js` would load every
 * command first. Keep its imports type-only.
 */

/** Whether the Laravel CLI started this run. An empty `LARAVEL_CLI` counts as unset. */
export const runByLaravelCli = (): boolean => Boolean(process.env.LARAVEL_CLI)

/**
 * How copy names Cloud, as in `Run \`${cloud()} auth\``: `laravel cloud` when the Laravel CLI runs
 * it, and `cloud` otherwise. Read on each call, so a test can set `LARAVEL_CLI` for one run. Help
 * text calls it once, at load: the build bakes that into the manifest as `cloud`, which is why
 * `renameInHelp` exists.
 */
export const cloud = (): string => (runByLaravelCli() ? 'laravel cloud' : 'cloud')

/**
 * Declared in `package.json` under `oclif.hooks`. It changes the Config that help, `--version` and
 * the not-found hook read. A running command gets a Config oclif loads again from `package.json`,
 * so its `this.config.bin` is still `cloud`; copy names Cloud with `cloud()` instead.
 */
export const init: Hook.Init = async function ({ config }) {
  if (!runByLaravelCli()) {
    return
  }

  // `Interfaces.Config` types these readonly, but the `Config` oclif hands the hook holds them as
  // plain fields and reads them only afterwards: help and not-found read `bin`, `--version` prints
  // `userAgent`, and `CLOUD_*` variables are looked up under `bin` and its aliases.
  const loaded = config as Writable<typeof config, 'bin' | 'binAliases' | 'userAgent'>

  loaded.binAliases = [...(config.binAliases ?? []), config.bin]
  loaded.bin = cloud()
  loaded.userAgent = `Laravel Cloud ${config.version}`

  renameInHelp(config.commands)
}

type HelpText = { summary?: string | undefined; description?: string | undefined }

/**
 * Help reads flag and command descriptions from the manifest, which the build wrote with `cloud()`
 * as `cloud`, so `cloud <command>` there becomes `laravel cloud <command>`. Only Cloud's own
 * command names count, so prose that says "cloud" stays as it is.
 */
export function renameInHelp(
  commands: readonly (HelpText & { id: string; flags?: Record<string, HelpText> })[],
): void {
  // Unsorted on purpose: the lookahead after the alternation rejects an id that is only the start
  // of a longer one, so `deploy` backs off to `deploy:monitor`.
  const ids = commands.map((command) => command.id.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'))

  if (ids.length === 0) {
    return
  }

  // Skips a mention that already says `laravel cloud`: oclif's entry for an alias shares its
  // command's `flags`, so the same text comes round more than once, and a description built with
  // `cloud()` under `LARAVEL_CLI` (no manifest, as in `pnpm dev`) arrives renamed.
  const mention = new RegExp(
    `(?<![\\w@/.:-])(?<!laravel )cloud (?=(?:${ids.join('|')})(?![\\w:-]))`,
    'g',
  )
  const rename = (text: HelpText) => {
    if (text.summary !== undefined) {
      text.summary = text.summary.replace(mention, `${cloud()} `)
    }

    if (text.description !== undefined) {
      text.description = text.description.replace(mention, `${cloud()} `)
    }
  }

  for (const command of commands) {
    rename(command)
    Object.values(command.flags ?? {}).forEach(rename)
  }
}
