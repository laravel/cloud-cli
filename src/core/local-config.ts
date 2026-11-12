import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * `.cloud/config.json` at the git root, or the working directory when there is no repo. This is
 * what `cloud repo-config` writes, so a command run inside a project knows which application it
 * belongs to without being told.
 */

// Keyed by working directory, since that decides which file is read; one process can run several
// commands from different directories (the feature tests do).
let cached: { cwd: string; config: Record<string, unknown> } | undefined

export async function localConfigPath(): Promise<string> {
  // Lazily imported: it shells out through execa, which a JSON run should not pay to load.
  // `getRoot` alone, not `isRepo` first — `--show-toplevel` already fails outside a repo, and
  // each of these is a subprocess spawn on the path to the organization picker.
  const { getRoot } = await import('./git.js')
  const root = await getRoot()

  return join(root ?? process.cwd(), '.cloud', 'config.json')
}

export async function localConfig(): Promise<Record<string, unknown>> {
  const cwd = process.cwd()

  if (cached?.cwd !== cwd) {
    cached = { cwd, config: readConfig(await localConfigPath()) }
  }

  return cached.config
}

function readConfig(path: string): Record<string, unknown> {
  if (!existsSync(path)) {
    return {}
  }

  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))

    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
  } catch {
    // A hand-mangled file should not stop a command that was given its arguments anyway.
    return {}
  }
}

const stringAt = async (key: string): Promise<string | null> => {
  const value = (await localConfig())[key]

  return typeof value === 'string' && value !== '' ? value : null
}

export const localApplicationId = (): Promise<string | null> => stringAt('application_id')

export const localEnvironmentId = (): Promise<string | null> => stringAt('environment_id')

/** What `repo:config` writes. Merged into whatever is there, so nothing else in the file is lost. */
export async function setLocalConfig(values: Record<string, unknown>): Promise<string> {
  const path = await localConfigPath()
  const merged = { ...(await localConfig()), ...values }

  write(path, merged)

  cached = { cwd: process.cwd(), config: merged }

  return path
}

/** As `setLocalConfig`, for a checkout other than the one the command runs in. */
export function setLocalConfigIn(directory: string, values: Record<string, unknown>): string {
  const path = join(directory, '.cloud', 'config.json')

  write(path, { ...readConfig(path), ...values })

  return path
}

function write(path: string, config: Record<string, unknown>): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(config, null, 4)}\n`)
}
