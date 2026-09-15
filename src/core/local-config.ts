import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * `.cloud/config.json` at the git root, or the working directory when there is no repo. Port of
 * `App\LocalConfig` — what `cloud repo-config` writes, so a command run inside a project knows
 * which application it belongs to without being told.
 */

let cached: Record<string, unknown> | undefined

export async function localConfigPath(): Promise<string> {
  // Lazily imported: it shells out through execa, which a JSON run should not pay to load.
  // `getRoot` alone, not `isRepo` first — `--show-toplevel` already fails outside a repo, and
  // each of these is a subprocess spawn on the path to the organisation picker.
  const { getRoot } = await import('./git.js')
  const root = await getRoot()

  return join(root ?? process.cwd(), '.cloud', 'config.json')
}

export async function localConfig(): Promise<Record<string, unknown>> {
  if (cached !== undefined) {
    return cached
  }

  const path = await localConfigPath()

  if (!existsSync(path)) {
    cached = {}

    return cached
  }

  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))

    cached =
      typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
  } catch {
    // A hand-mangled file should not stop a command that was given its arguments anyway.
    cached = {}
  }

  return cached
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

  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(merged, null, 4)}\n`)

  cached = merged

  return path
}
