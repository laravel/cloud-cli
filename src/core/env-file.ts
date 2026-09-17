import { readFile } from 'node:fs/promises'

/**
 * A project's own `.env`, and which of its keys are worth offering.
 *
 * `ship` reads the file to ask whether the variables a person added themselves should go up with
 * the application. The ones a fresh Laravel install ships with are not interesting — Cloud sets
 * its own `DB_*`, `REDIS_*` and the rest, and pushing a local `DB_HOST` of `127.0.0.1` would be
 * actively wrong — so those are subtracted and what is left is what someone chose to add.
 *
 * The list is Laravel's stock `.env.example`, transcribed from the PHP CLI's `config/env.php`.
 * It dates: a key Laravel adds later will be offered until this is updated, which is a harmless
 * extra option rather than a wrong one.
 */
export const LARAVEL_ENV_KEYS: ReadonlySet<string> = new Set([
  'APP_NAME',
  'APP_ENV',
  'APP_KEY',
  'APP_DEBUG',
  'APP_URL',
  'APP_LOCALE',
  'APP_FALLBACK_LOCALE',
  'APP_FAKER_LOCALE',
  'APP_MAINTENANCE_DRIVER',
  'APP_MAINTENANCE_STORE',
  'PHP_CLI_SERVER_WORKERS',
  'BCRYPT_ROUNDS',
  'LOG_CHANNEL',
  'LOG_STACK',
  'LOG_DEPRECATIONS_CHANNEL',
  'LOG_LEVEL',
  'DB_CONNECTION',
  'DB_HOST',
  'DB_PORT',
  'DB_DATABASE',
  'DB_USERNAME',
  'DB_PASSWORD',
  'SESSION_DRIVER',
  'SESSION_LIFETIME',
  'SESSION_ENCRYPT',
  'SESSION_PATH',
  'SESSION_DOMAIN',
  'BROADCAST_CONNECTION',
  'FILESYSTEM_DISK',
  'QUEUE_CONNECTION',
  'CACHE_STORE',
  'CACHE_PREFIX',
  'MEMCACHED_HOST',
  'REDIS_CLIENT',
  'REDIS_HOST',
  'REDIS_PASSWORD',
  'REDIS_PORT',
  'MAIL_MAILER',
  'MAIL_SCHEME',
  'MAIL_HOST',
  'MAIL_PORT',
  'MAIL_USERNAME',
  'MAIL_PASSWORD',
  'MAIL_FROM_ADDRESS',
  'MAIL_FROM_NAME',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_DEFAULT_REGION',
  'AWS_BUCKET',
  'AWS_USE_PATH_STYLE_ENDPOINT',
  'VITE_APP_NAME',
  'REVERB_APP_ID',
  'REVERB_APP_KEY',
  'REVERB_APP_SECRET',
  'REVERB_HOST',
  'REVERB_PORT',
  'REVERB_SCHEME',
  'VITE_REVERB_APP_KEY',
  'VITE_REVERB_HOST',
  'VITE_REVERB_PORT',
  'VITE_REVERB_SCHEME',
])

/**
 * Parses the subset of dotenv this needs: `KEY=value`, with optional quotes and `export`.
 *
 * Not a general dotenv implementation — no interpolation, no multi-line values. A file it cannot
 * read is not an error: the variables are a convenience and a project we cannot parse should not
 * stop the ship.
 */
export async function readEnvFile(path: string): Promise<Map<string, string>> {
  const variables = new Map<string, string>()

  const contents = await readFile(path, 'utf8').catch(() => null)

  if (contents === null) {
    return variables
  }

  for (const line of contents.split('\n')) {
    const trimmed = line.trim().replace(/^export\s+/, '')

    if (trimmed === '' || trimmed.startsWith('#')) {
      continue
    }

    const split = trimmed.indexOf('=')

    if (split <= 0) {
      continue
    }

    const key = trimmed.slice(0, split).trim()
    const raw = trimmed.slice(split + 1).trim()
    const quoted = /^(['"])(.*)\1$/.exec(raw)

    variables.set(key, quoted?.[2] ?? raw)
  }

  return variables
}

/** What someone added on top of a stock install. */
export const customKeys = (variables: ReadonlyMap<string, string>): string[] =>
  [...variables.keys()].filter((key) => !LARAVEL_ENV_KEYS.has(key))
