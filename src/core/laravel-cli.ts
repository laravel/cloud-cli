import type { Hook } from '@oclif/core'
import type { Writable } from 'type-fest'

/**
 * The Laravel CLI runs Cloud as `laravel cloud`, with `LARAVEL_CLI` naming the running `laravel`.
 * Help, examples and suggestions then spell the command the way it was typed, and `--version` reads
 * the way the Laravel CLI parses it, its last word. Run as `cloud`, nothing changes.
 */
export const runByLaravelCli = (): boolean => Boolean(process.env.LARAVEL_CLI)

/**
 * How a hint names Cloud, as in `Run \`${cloud()} auth\``: `laravel cloud` when the Laravel CLI runs
 * it, and `cloud` otherwise. Read on each call, since a test can set `LARAVEL_CLI` for one run.
 */
export const cloud = (): string => (runByLaravelCli() ? 'laravel cloud' : 'cloud')

/** Declared in `package.json` under `oclif.hooks`, as `INIT` in `src/index.ts`. */
export const init: Hook.Init = async function ({ config }) {
  if (!runByLaravelCli()) {
    return
  }

  // oclif reads only `bin`'s fields here; the rest of `Config` stays as loaded.
  const loaded = config as Writable<typeof config, 'bin' | 'binAliases' | 'userAgent'>

  // oclif derives `CLOUD_*` variable names from `bin` and its aliases, so `cloud` stays one.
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
  const ids = commands
    .map((command) => command.id.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .toSorted((a, b) => b.length - a.length)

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
