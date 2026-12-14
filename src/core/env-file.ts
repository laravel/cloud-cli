import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Project } from './project.js'

/**
 * A project's own environment file, and which of its variables are worth offering.
 *
 * `ship` and `deploy --push-env` read it to offer the variables a person added themselves. Two
 * kinds are never offered. A key the framework's starter ships with is not interesting — Cloud
 * sets its own `DB_*`, `REDIS_*` and the rest. And a value pointing at the
 * local machine would be actively wrong on Cloud, whatever the key is called: a `DB_HOST` of
 * `127.0.0.1`, a `DATABASE_URL` at `localhost`.
 */

/**
 * Laravel's stock `.env.example`. It dates: a key Laravel adds later will be offered until this is
 * updated, which is a harmless extra option rather than a wrong one.
 */
const LARAVEL_ENV_KEYS: ReadonlySet<string> = new Set([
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
 * The `.env.example` that Laravel Go and Laravel Rust ship, which is one file in two copies, plus
 * the port Cloud sets on every Go and Rust app. It dates the same way Laravel's does. The Slack,
 * Telnyx and SMS sender credentials stay on offer: Cloud has nothing to inject for them.
 */
const LARAVEL_GO_RUST_ENV_KEYS: ReadonlySet<string> = new Set([
  'APP_NAME',
  'APP_ENV',
  'APP_KEY',
  'APP_DEBUG',
  'APP_URL',
  'LOG_CHANNEL',
  'LOG_LEVEL',
  'DB_CONNECTION',
  'DATABASE_URL',
  'DB_READ_HOSTS',
  'DB_STICKY',
  'SESSION_DRIVER',
  'SESSION_CONNECTION',
  'SESSION_TABLE',
  'SESSION_LIFETIME',
  'SESSION_ENCRYPT',
  'REDIS_URL',
  'REDIS_DB',
  'REDIS_CACHE_DB',
  'CACHE_STORE',
  'DB_CACHE_CONNECTION',
  'DB_CACHE_TABLE',
  'DB_CACHE_LOCK_CONNECTION',
  'DB_CACHE_LOCK_TABLE',
  'QUEUE_CONNECTION',
  'DB_QUEUE_CONNECTION',
  'DB_QUEUE_TABLE',
  'DB_QUEUE',
  'DB_QUEUE_FAILED_CONNECTION',
  'DB_QUEUE_FAILED_TABLE',
  'REDIS_QUEUE_CONNECTION',
  'REDIS_QUEUE',
  'SQS_PREFIX',
  'SQS_QUEUE',
  'SQS_SUFFIX',
  'INERTIA_SSR',
  'BCRYPT_ROUNDS',
  'BROADCAST_CONNECTION',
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
  'FILESYSTEM_DISK',
  'MAIL_MAILER',
  'MAIL_FROM_ADDRESS',
  'MAIL_FROM_NAME',
  'RESEND_API_KEY',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_DEFAULT_REGION',
  'AWS_BUCKET',
  'AWS_USE_PATH_STYLE_ENDPOINT',
  'SMS_SENDER',
  'PORT',
])

/**
 * Parses the subset of dotenv this needs: `KEY=value`, with optional quotes and `export`.
 *
 * Not a general dotenv implementation — no interpolation, no multi-line values. A file it cannot
 * read is not an error: the variables are a convenience and a project we cannot parse should not
 * stop the ship.
 */
export async function readEnvFile(path: string): Promise<Map<string, string>> {
  const contents = await readFile(path, 'utf8').catch(() => null)

  return contents === null ? new Map() : parseEnv(contents)
}

function parseEnv(contents: string): Map<string, string> {
  const variables = new Map<string, string>()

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

const SYMFONY_ENV_KEYS: ReadonlySet<string> = new Set([
  'APP_ENV',
  'APP_SECRET',
  'DATABASE_URL',
  'MESSENGER_TRANSPORT_DSN',
  'MAILER_DSN',
  'CORS_ALLOW_ORIGIN',
])

/** Cloud sets the port, and a local `NODE_ENV` is almost always `development`. */
const NODE_ENV_KEYS: ReadonlySet<string> = new Set(['NODE_ENV', 'PORT'])

/** The production defaults Cloud sets on every Ruby app. */
const RUBY_ENV_KEYS = ['RACK_ENV', 'BUNDLE_WITHOUT', 'PORT']

/**
 * Rails gets more. `SECRET_KEY_BASE` and `RAILS_MASTER_KEY` stay on offer: Cloud generates a new
 * secret, and a migrating app needs its own to keep sessions and decrypt its credentials.
 */
const RAILS_ENV_KEYS: ReadonlySet<string> = new Set([
  ...RUBY_ENV_KEYS,
  'RAILS_ENV',
  'DISABLE_SPRING',
  'RAILS_LOG_TO_STDOUT',
])

function stockKeys(project: Project | null): ReadonlySet<string> {
  switch (project?.framework) {
    case 'laravel':
      return LARAVEL_ENV_KEYS
    case 'symfony':
      return SYMFONY_ENV_KEYS
    case 'django':
      return new Set(['DEBUG', 'ALLOWED_HOSTS'])
    case 'flask':
      return new Set(['FLASK_APP', 'FLASK_DEBUG'])
    case 'rails':
      return RAILS_ENV_KEYS
    case 'laravel-go':
    case 'laravel-rust':
      return LARAVEL_GO_RUST_ENV_KEYS
    case 'rocket':
      // Rocket reads its own address and port, and Cloud sets both.
      return new Set(['PORT', 'ROCKET_ADDRESS', 'ROCKET_PORT'])
  }

  switch (project?.runtime) {
    case 'node':
    case 'bun':
    case 'deno':
      return NODE_ENV_KEYS
    case 'ruby':
      return new Set(RUBY_ENV_KEYS)
    case 'go':
    case 'rust':
      return new Set(['PORT'])
    default:
      return new Set()
  }
}

/**
 * Read in order, a later file overriding an earlier one, the way each framework loads them.
 *
 * Symfony commits `.env` and deploys it with the code, so only the uncommitted `.env.local` holds
 * anything worth pushing. Next.js, TanStack Start and Bun load `.env.local` over `.env`.
 */
function envFiles(project: Project | null): string[] {
  if (project?.framework === 'symfony') {
    return ['.env.local']
  }

  if (
    project?.framework === 'nextjs' ||
    project?.framework === 'tanstack-start' ||
    project?.runtime === 'bun'
  ) {
    return ['.env', '.env.local']
  }

  return ['.env']
}

const envFileToWrite = (project: Project | null): string => envFiles(project).at(-1) ?? '.env'

/**
 * Sets one variable in the file that wins locally — `.env.local` where the framework loads it over
 * `.env`, which may be committed there — replacing it in place so the rest of the file is untouched.
 */
export async function writeEnvVariable(
  root: string,
  project: Project | null,
  key: string,
  value: string,
): Promise<string> {
  const path = join(root, envFileToWrite(project))
  const contents = (await readFile(path, 'utf8').catch(() => null)) ?? ''
  const existing = new RegExp(`^([ \\t]*(?:export[ \\t]+)?)${key}[ \\t]*=.*$`, 'm')

  const updated = existing.test(contents)
    ? contents.replace(existing, (_, prefix: string) => `${prefix}${key}=${value}`)
    : `${contents}${contents === '' || contents.endsWith('\n') ? '' : '\n'}${key}=${value}\n`

  await writeFile(path, updated)

  return path
}

/**
 * The file `writeEnvVariable` would write `key` to, and whether it already sets it to something. A
 * blank `KEY=` is a placeholder, not a key that replacing would lose. Null when the project has
 * none of its env files, so there is no sign this directory is where the key belongs.
 */
export async function envVariableTarget(
  root: string,
  project: Project | null,
  key: string,
): Promise<{ file: string; isSet: boolean } | null> {
  const contents = await Promise.all(
    envFiles(project).map((file) => readFile(join(root, file), 'utf8').catch(() => null)),
  )

  if (contents.every((content) => content === null)) {
    return null
  }

  const target = contents.at(-1) ?? null

  return { file: envFileToWrite(project), isSet: (parseEnv(target ?? '').get(key) ?? '') !== '' }
}

/** The host names that mean "this machine"; a hostname that merely contains one is left alone. */
const LOCAL_HOST =
  /(?<![\w.-])(?:localhost|127\.0\.0\.1|0\.0\.0\.0|host\.docker\.internal)(?![\w.-])|(?<![\w:])(?:\[::1\]|::1)(?![\w:])/i

export const pointsAtLocalMachine = (value: string): boolean => LOCAL_HOST.test(value)

/** Every variable the project's environment files set, stock keys and local hosts included. */
export async function localVariables(
  root: string,
  project: Project | null,
): Promise<Map<string, string>> {
  const variables = new Map<string, string>()

  for (const file of envFiles(project)) {
    for (const [key, value] of await readEnvFile(join(root, file))) {
      variables.set(key, value)
    }
  }

  return variables
}

/**
 * What someone added on top of the framework's starter, with nothing that only works locally. A
 * blank value is a placeholder, and sending it would only set an empty variable on Cloud.
 */
export async function customVariables(
  root: string,
  project: Project | null,
): Promise<Map<string, string>> {
  const stock = stockKeys(project)
  const variables = await localVariables(root, project)

  for (const [key, value] of variables) {
    if (value === '' || stock.has(key) || pointsAtLocalMachine(value)) {
      variables.delete(key)
    }
  }

  return variables
}

/** The local keys Cloud lacks or holds a different value for, in the order the file has them. */
export function notOnCloud(
  local: ReadonlyMap<string, string>,
  remote: readonly { key: string; value: string }[],
): string[] {
  const cloud = new Map(remote.map(({ key, value }) => [key, value]))

  return [...local].filter(([key, value]) => cloud.get(key) !== value).map(([key]) => key)
}
