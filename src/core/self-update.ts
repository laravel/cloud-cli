import { realpathSync } from 'node:fs'
import { execa } from 'execa'
import { CloudError } from './errors.js'
import { cloud, runByLaravelCli } from './laravel-cli.js'
import { latestUrl } from './update-notice.js'

export type Installer = 'homebrew' | 'npm' | 'pnpm' | 'bun' | 'yarn'

const LABELS: Record<Installer, string> = {
  homebrew: 'Homebrew',
  npm: 'npm',
  pnpm: 'pnpm',
  bun: 'Bun',
  yarn: 'Yarn',
}

export const installerLabel = (installer: Installer): string => LABELS[installer]

/**
 * Read from the path the CLI was started from, before and after resolving links. pnpm's shim
 * points at its global directory but the file resolves into the store, which a project install
 * shares, so only the unresolved path says "global". Homebrew and Bun are the other way round:
 * the bin is a link, and only its target names them.
 *
 * Volta, npx and a project's own `node_modules` are deliberately unknown: upgrading those with a
 * global install would leave the `cloud` being run untouched.
 */
export function installerFor(paths: readonly string[]): Installer | null {
  const normalized = paths.map((path) => path.replaceAll('\\', '/'))
  const any = (pattern: RegExp) => normalized.some((path) => pattern.test(path))

  if (any(/\/\.volta\/|\/_npx\//)) {
    return null
  }

  if (any(/\/Cellar\/cloud\//)) {
    return 'homebrew'
  }

  if (any(/\/pnpm\/global\//)) {
    return 'pnpm'
  }

  if (any(/\/\.bun\/install\/global\//)) {
    return 'bun'
  }

  if (any(/\/yarn\/global\//)) {
    return 'yarn'
  }

  // `lib/node_modules` on Unix, `npm/node_modules` under `%APPDATA%` on Windows; a project's own
  // install is a bare `node_modules`.
  if (any(/\/(lib|npm)\/node_modules\/@laravel\/cloud-cli\//)) {
    return 'npm'
  }

  return null
}

/** Where `laravel extension install cloud` puts Cloud, the one copy `laravel extension upgrade` updates. */
const LARAVEL_CLI_EXTENSION = /\/\.laravel\/extensions\/cloud\//

/**
 * How to update this copy, as a sentence: `self-update`, unless the Laravel CLI runs it. Then it
 * must never update itself, and `laravel extension upgrade cloud` reaches only the copy it
 * installed. The Laravel CLI prefers an application's own copy, from the `node_modules` under
 * `LARAVEL_PROJECT_ROOT`, and falls back to one on the PATH; those update the way they were
 * installed. Null for the Laravel CLI's own copy, which it keeps up to date itself.
 */
export function howToUpdate(
  name: string,
  paths: readonly string[] = launchPaths(),
  root: string | undefined = process.env.LARAVEL_PROJECT_ROOT,
): string | null {
  if (!runByLaravelCli()) {
    return `Run \`${cloud()} self-update\` to update.`
  }

  const normalized = paths.map((path) => path.replaceAll('\\', '/'))

  if (normalized.some((path) => LARAVEL_CLI_EXTENSION.test(path))) {
    return null
  }

  const modules = root ? `${root.replaceAll('\\', '/').replace(/\/$/, '')}/node_modules/` : null

  if (modules !== null && normalized.some((path) => path.startsWith(modules))) {
    return `Update the application's \`${name}\` package.`
  }

  const installer = installerFor(paths)

  if (installer !== null) {
    const [command, args] = upgradeCommand(installer, name, 'latest')

    return `Run \`${command} ${args.join(' ')}\` to update.`
  }

  return 'Update it the way you installed it.'
}

/** The script node was started with, and where it really lives. */
export function launchPaths(script: string | undefined = process.argv[1]): string[] {
  if (script === undefined) {
    return []
  }

  try {
    return [script, realpathSync(script)]
  } catch {
    return [script]
  }
}

/** What each installer runs. A version is pinned so a slow mirror can't hand back the old one. */
export function upgradeCommand(
  installer: Installer,
  name: string,
  version: string,
): [string, string[]] {
  const target = `${name}@${version}`

  switch (installer) {
    case 'homebrew':
      return ['brew', ['upgrade', 'laravel/cloud-cli/cloud']]
    case 'npm':
      return ['npm', ['install', '--global', target]]
    case 'pnpm':
      return ['pnpm', ['add', '--global', target]]
    case 'bun':
      return ['bun', ['add', '--global', target]]
    case 'yarn':
      return ['yarn', ['global', 'add', target]]
  }
}

export async function latestVersion(registry: string, name: string): Promise<string> {
  const url = latestUrl(registry, name)
  let response: Response

  try {
    response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    throw new CloudError(`Could not reach the npm registry: ${(error as Error).message}`)
  }

  if (!response.ok) {
    throw new CloudError(`Could not read the latest version: HTTP ${response.status} from ${url}`)
  }

  const { version } = (await response.json()) as { version?: unknown }

  if (typeof version !== 'string') {
    throw new CloudError(`Could not read the latest version: ${url} sent no version.`)
  }

  return version
}

export async function runUpgrade(command: string, args: readonly string[]): Promise<void> {
  const result = await execa(command, args, { all: true, reject: false })

  if (result.exitCode !== 0) {
    const output = (result.all ?? '').trim().split('\n').slice(-10).join('\n')

    throw new CloudError(
      `Could not update: \`${command} ${args.join(' ')}\` failed${output === '' ? '.' : `:\n\n${output}`}`,
      { code: 'command_failed' },
    )
  }
}

/**
 * Asks the `cloud` on the PATH, since that is what runs next, and Homebrew can finish without
 * installing anything when its formula has not caught up with npm yet.
 */
export async function installedVersion(bin: string): Promise<string | null> {
  const result = await execa(bin, ['--version'], { reject: false })

  return /\/(\d+\.\d+\.\d+\S*)/.exec(result.stdout)?.[1] ?? null
}
