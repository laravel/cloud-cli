import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execa } from 'execa'
import type { Application } from '../models/types.js'
import { remoteRepo } from './git.js'
import { localApplicationId } from './local-config.js'

/**
 * The Artisan commands of the checkout you are standing in, so `command:run` can complete them.
 *
 * Only when the checkout *is* the application's: completing against somebody else's project would
 * offer commands the environment does not have, which is worse than offering none.
 */

/** Command name to the options it takes, `=` suffixed on the ones that want a value. */
export type ArtisanCommands = Record<string, string[]>

/** Symfony gives every command these. Suggesting them would bury the ones that matter. */
const GLOBAL_OPTIONS = new Set([
  '--help',
  '--quiet',
  '--verbose',
  '--version',
  '--ansi',
  '--no-ansi',
  '--no-interaction',
  '--env',
])

const PREFIX = 'php artisan '

export async function localArtisanCommands(
  application: Application | null,
): Promise<ArtisanCommands | null> {
  if (!existsSync(join(process.cwd(), 'artisan')) || !(await isTheSameProject(application))) {
    return null
  }

  // No shell, and a timeout: `artisan list` boots the whole framework, so a project that hangs on
  // boot would otherwise hang the prompt that was going to use this.
  const result = await execa('php', ['artisan', 'list', '--format=json'], {
    reject: false,
    timeout: 5000,
  })

  if (result.exitCode !== 0 || typeof result.stdout !== 'string') {
    return null
  }

  try {
    return parse(JSON.parse(result.stdout) as Listing)
  } catch {
    return null
  }
}

/** The local config knows outright; without it the checkout's remote has to name the repository. */
async function isTheSameProject(application: Application | null): Promise<boolean> {
  if (application === null || application.repositoryFullName === null) {
    return false
  }

  if ((await localApplicationId()) === application.id) {
    return true
  }

  return (await remoteRepo()) === application.repositoryFullName
}

type Listing = {
  commands?: {
    name?: string
    definition?: { options?: Record<string, { name?: string; accept_value?: boolean }> }
  }[]
}

function parse(listing: Listing): ArtisanCommands | null {
  const commands: ArtisanCommands = {}

  for (const command of listing.commands ?? []) {
    if (command.name === undefined) {
      continue
    }

    commands[command.name] = Object.values(command.definition?.options ?? {})
      .filter((option) => option.name !== undefined && !GLOBAL_OPTIONS.has(option.name))
      .map((option) => `${option.name}${option.accept_value === true ? '=' : ''}`)
  }

  return Object.keys(commands).length === 0 ? null : commands
}

/**
 * What to offer for what has been typed so far: command names while the name is still being
 * written, that command's own options once it has been.
 */
export function artisanSuggestions(value: string, commands: ArtisanCommands): string[] {
  if (!value.startsWith(PREFIX)) {
    return []
  }

  const rest = value.slice(PREFIX.length)
  const space = rest.indexOf(' ')

  if (space === -1) {
    return Object.keys(commands)
      .filter((name) => name.startsWith(rest))
      .map((name) => PREFIX + name)
  }

  const options = commands[rest.slice(0, space)]

  if (options === undefined) {
    return []
  }

  const tokens = rest.split(' ')
  const last = tokens.at(-1) ?? ''
  const prefix = `${PREFIX}${tokens.slice(0, -1).join(' ')} `

  return options.filter((option) => option.startsWith(last)).map((option) => prefix + option)
}
