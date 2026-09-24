import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { baseUrl, DEFAULT_URL } from './cloud.js'

/**
 * The on-disk format is shared with the CLI this replaced, so both can be installed at once and
 * a user can switch between them without re-authenticating. Do not restructure it.
 */
const ConfigSchema = z
  .object({
    api_tokens: z.array(z.string()).default([]),
    skills_install_prompted_at: z.string().nullish(),
  })
  .loose()

export type CloudConfig = z.infer<typeof ConfigSchema>

/**
 * A non-default `CLOUD_BASE_URL` gets its own file, keyed by host with dots replaced by dashes.
 * That's what keeps staging tokens from overwriting production ones.
 */
export function configFileName(): string {
  const url = baseUrl()

  if (url === DEFAULT_URL) {
    return 'config.json'
  }

  return `${new URL(url).host.replaceAll('.', '-')}-config.json`
}

/**
 * `$HOME/.config/cloud`, and deliberately **not** `$XDG_CONFIG_HOME`: the CLI this replaced does
 * not read it, so honoring it would put the two on different files for anyone who sets it — and
 * the whole point of the format is that both read the same one. To isolate a test, set `HOME`.
 */
export function configDirectory(): string {
  const home = process.env.HOME?.trim() || process.env.USERPROFILE?.trim() || homedir()

  return join(home, '.config', 'cloud')
}

export function configPath(): string {
  return join(configDirectory(), configFileName())
}

export class ConfigStore {
  protected config: CloudConfig
  readonly path: string

  constructor(path = configPath()) {
    this.path = path
    this.config = ConfigStore.load(path)
  }

  protected static load(path: string): CloudConfig {
    tightenPermissions(path)

    let contents: string

    try {
      contents = readFileSync(path, 'utf8')
    } catch {
      return { api_tokens: [] }
    }

    let parsed: unknown

    try {
      parsed = JSON.parse(contents)
    } catch {
      throw new Error(`${path} is not valid JSON. Fix or delete it, then run the command again.`)
    }

    const result = ConfigSchema.safeParse(parsed)

    if (!result.success) {
      throw new Error(
        `${path} is not in the expected format: ${result.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ')}`,
      )
    }

    return result.data
  }

  get<Key extends keyof CloudConfig>(key: Key): CloudConfig[Key] {
    return this.config[key]
  }

  has(key: keyof CloudConfig): boolean {
    return this.config[key] !== undefined && this.config[key] !== null
  }

  set<Key extends keyof CloudConfig>(key: Key, value: CloudConfig[Key]): void {
    this.config[key] = value
    this.save()
  }

  apiTokens(): string[] {
    return this.config.api_tokens
  }

  setApiTokens(tokens: readonly string[]): void {
    this.config.api_tokens = [...new Set(tokens)]
    this.save()
  }

  addApiToken(token: string): void {
    this.setApiTokens([...this.config.api_tokens, token])
  }

  removeApiToken(token: string): void {
    this.setApiTokens(this.config.api_tokens.filter((existing) => existing !== token))
  }

  /**
   * Written via a temp file and renamed so an interrupted write can't truncate the token store,
   * and with 0600/0700 modes rather than whatever umask allows.
   */
  protected save(): void {
    const directory = dirname(this.path)

    mkdirSync(directory, { recursive: true, mode: 0o700 })

    const temporary = `${this.path}.${process.pid}.tmp`

    writeFileSync(temporary, `${JSON.stringify(this.config, null, 4)}`, { mode: 0o600 })
    renameSync(temporary, this.path)
  }
}

/**
 * `save` only sets modes on what it creates, so a directory or token file left group-readable by
 * the CLI this replaced stayed that way — and on macOS every local account is in `staff`. The
 * directory alone would be enough to shut others out; the file is tightened too in case it moves.
 */
function tightenPermissions(path: string): void {
  try {
    chmodSync(dirname(path), 0o700)
    chmodSync(path, 0o600)
  } catch {
    // Missing, or not ours to change: either way the read that follows decides what happens.
  }
}
