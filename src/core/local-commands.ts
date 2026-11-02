import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { execa } from 'execa'
import type { Application } from '../models/types.js'
import { remoteRepo } from './git.js'
import { localApplicationId } from './local-config.js'
import { detectProject } from './project.js'

/**
 * The commands of the checkout you are standing in, so `command:run` can complete them: Artisan or
 * Symfony's console, a `package.json`'s scripts, a `deno.json`'s tasks, Django's `manage.py`,
 * Rails' `bin/rails`, a Rust package's binaries.
 *
 * Only when the checkout *is* the application's: completing against somebody else's project would
 * offer commands the environment does not have, which is worse than offering none.
 */

/** Command name to the options it takes, `=` suffixed on the ones that want a value. */
export type CommandMap = Record<string, string[]>

/**
 * `prefix` is what the prompt opens on and the only thing the suggestions understand. It is known
 * even when reading the commands failed, so a Laravel app whose `artisan list` timed out still
 * opens on `php artisan `.
 */
export type LocalCommands = { prefix: string; commands: CommandMap }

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

export async function localCommands(
  application: Application | null,
): Promise<LocalCommands | null> {
  const root = process.cwd()
  const project = await detectProject(root)

  if (project === null || !(await isTheSameProject(application))) {
    return null
  }

  switch (project.runtime) {
    case 'php':
      return phpCommands(root)
    case 'node':
      return { prefix: 'npm run ', commands: await scripts(root) }
    case 'bun':
      return { prefix: 'bun run ', commands: await scripts(root) }
    case 'deno':
      // `deno task` runs a `package.json` script as readily as a task of its own.
      return {
        prefix: 'deno task ',
        commands: { ...(await scripts(root)), ...(await tasks(root)) },
      }
    case 'python':
      return existsSync(join(root, 'manage.py')) ? djangoCommands(root) : null
    case 'ruby':
      return existsSync(join(root, 'bin/rails')) ? railsCommands(root) : null
    case 'rust':
      // Cloud puts every binary on the `PATH`, so a command is just its name.
      return { prefix: '', commands: await rustBinaries(root) }
    default:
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

/** By the file that runs, not the framework: a PHP app with an `artisan` has Artisan. */
async function phpCommands(root: string): Promise<LocalCommands | null> {
  for (const [script, prefix] of [
    ['artisan', 'php artisan '],
    ['bin/console', 'php bin/console '],
  ] as const) {
    if (existsSync(join(root, script))) {
      return { prefix, commands: await consoleCommands(root, script) }
    }
  }

  return null
}

/**
 * No shell, and a timeout: `list` boots the whole framework, so a project that hangs on boot would
 * otherwise hang the prompt that was going to use this.
 */
async function consoleCommands(root: string, script: string): Promise<CommandMap> {
  const result = await execa('php', [script, 'list', '--format=json'], {
    cwd: root,
    reject: false,
    timeout: 5000,
  })

  if (result.exitCode !== 0 || typeof result.stdout !== 'string') {
    return {}
  }

  try {
    return parseConsoleListing(JSON.parse(result.stdout) as ConsoleListing)
  } catch {
    return {}
  }
}

/**
 * `help --commands` boots Django, so it needs the project's own interpreter to find Django at all.
 * The prefix stays `python manage.py ` either way: that is what runs on Cloud, whatever the local
 * interpreter is called.
 */
async function djangoCommands(root: string): Promise<LocalCommands> {
  const python =
    ['.venv/bin/python', 'venv/bin/python']
      .map((path) => join(root, path))
      .find((path) => existsSync(path)) ?? 'python3'

  const result = await execa(python, ['manage.py', 'help', '--commands'], {
    cwd: root,
    reject: false,
    timeout: 5000,
  })

  const commands =
    result.exitCode === 0 && typeof result.stdout === 'string'
      ? parseDjangoCommands(result.stdout)
      : {}

  return { prefix: 'python manage.py ', commands }
}

/**
 * `-T` loads the app's Rakefile, so it gets the same timeout as the others. Run through `ruby`
 * rather than the binstub's shebang, which Windows cannot follow.
 */
async function railsCommands(root: string): Promise<LocalCommands> {
  const result = await execa('ruby', ['bin/rails', '-T'], {
    cwd: root,
    reject: false,
    timeout: 5000,
  })

  const commands =
    result.exitCode === 0 && typeof result.stdout === 'string' ? parseRailsTasks(result.stdout) : {}

  return { prefix: 'bin/rails ', commands }
}

/**
 * Cargo's own rules: the package's name for `src/main.rs`, a file or directory per binary under
 * `src/bin` unless `autobins` is off, and every `[[bin]]` by name.
 */
export async function rustBinaries(root: string): Promise<CommandMap> {
  const contents = await readFile(join(root, 'Cargo.toml'), 'utf8').catch(() => null)

  if (contents === null) {
    return {}
  }

  const { parse } = await import('smol-toml')
  let manifest: Record<string, unknown>

  try {
    manifest = parse(contents)
  } catch {
    return {}
  }

  const pkg = record(manifest.package)
  const names = new Set<string>()

  if (typeof pkg.name === 'string' && existsSync(join(root, 'src/main.rs'))) {
    names.add(pkg.name)
  }

  if (pkg.autobins !== false) {
    const entries = await readdir(join(root, 'src/bin'), { withFileTypes: true }).catch(() => [])

    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.rs')) {
        names.add(basename(entry.name, '.rs'))
      } else if (entry.isDirectory() && existsSync(join(root, 'src/bin', entry.name, 'main.rs'))) {
        names.add(entry.name)
      }
    }
  }

  for (const bin of Array.isArray(manifest.bin) ? manifest.bin : []) {
    const name = record(bin).name

    if (typeof name === 'string') {
      names.add(name)
    }
  }

  return Object.fromEntries([...names].map((name) => [name, []]))
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

async function scripts(root: string): Promise<CommandMap> {
  return namesOf(await readJson(join(root, 'package.json')), 'scripts')
}

async function tasks(root: string): Promise<CommandMap> {
  return namesOf(await readJson(join(root, 'deno.json')), 'tasks')
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

/** Scripts and tasks take no options anyone can know in advance, so each maps to none. */
export function namesOf(manifest: unknown, key: 'scripts' | 'tasks'): CommandMap {
  const section =
    typeof manifest === 'object' && manifest !== null
      ? (manifest as Record<string, unknown>)[key]
      : null

  if (typeof section !== 'object' || section === null || Array.isArray(section)) {
    return {}
  }

  return Object.fromEntries(Object.keys(section).map((name) => [name, []]))
}

/** One name per line, and nothing about options: `help --commands` does not say. */
export const parseDjangoCommands = (stdout: string): CommandMap =>
  Object.fromEntries(
    stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^[\w.:-]+$/.test(line))
      .map((name) => [name, []]),
  )

/**
 * `bin/rails db:migrate  # Migrate the database`. Older Rails prints `rails` or `rake` in front, and
 * a task taking arguments shows them in brackets, which are not part of what you type.
 */
export const parseRailsTasks = (stdout: string): CommandMap =>
  Object.fromEntries(
    stdout
      .split('\n')
      .flatMap((line) => /^(?:bin\/rails|rails|rake)\s+([\w:.-]+)/.exec(line)?.[1] ?? [])
      .map((name) => [name, []]),
  )

export type ConsoleListing = {
  commands?: {
    name?: string
    definition?: { options?: Record<string, { name?: string; accept_value?: boolean }> }
  }[]
}

export function parseConsoleListing(listing: ConsoleListing): CommandMap {
  const commands: CommandMap = {}

  for (const command of listing.commands ?? []) {
    if (command.name === undefined) {
      continue
    }

    commands[command.name] = Object.values(command.definition?.options ?? {})
      .filter((option) => option.name !== undefined && !GLOBAL_OPTIONS.has(option.name))
      .map((option) => `${option.name}${option.accept_value === true ? '=' : ''}`)
  }

  return commands
}

/**
 * What to offer for what has been typed so far: command names while the name is still being
 * written, that command's own options once it has been.
 */
export function commandSuggestions(value: string, local: LocalCommands): string[] {
  const { prefix, commands } = local

  if (!value.startsWith(prefix)) {
    return []
  }

  const rest = value.slice(prefix.length)
  const space = rest.indexOf(' ')

  if (space === -1) {
    return Object.keys(commands)
      .filter((name) => name.startsWith(rest))
      .map((name) => prefix + name)
  }

  const options = commands[rest.slice(0, space)]

  if (options === undefined) {
    return []
  }

  const tokens = rest.split(' ')
  const last = tokens.at(-1) ?? ''
  const typed = `${prefix}${tokens.slice(0, -1).join(' ')} `

  return options.filter((option) => option.startsWith(last)).map((option) => typed + option)
}
