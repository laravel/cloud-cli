export const API_TOKEN_ENV_VAR = 'LARAVEL_CLOUD_TOKEN'
export const DEFAULT_URL = 'https://cloud.laravel.com'

/** A bare host in CLOUD_BASE_URL is assumed to be https. */
export function baseUrl(): string {
  const configured = process.env.CLOUD_BASE_URL?.trim()

  if (!configured) {
    return DEFAULT_URL
  }

  return /^https?:\/\//.test(configured) ? configured : `https://${configured}`
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Whether a token would cross the network unencrypted. Loopback and the reserved `.test` and
 * `.localhost` names never leave the machine, which is where an `http:` base URL is legitimate.
 */
export function sendsTokenInCleartext(): boolean {
  const { protocol, hostname } = new URL(baseUrl())

  return (
    protocol === 'http:' &&
    !LOOPBACK.has(hostname) &&
    !hostname.endsWith('.test') &&
    !hostname.endsWith('.localhost')
  )
}

export function apiBaseUrl(): string {
  return `${baseUrl()}/api`
}

/** An empty or blank value counts as unset, not as a token that happens to be blank. */
export function apiTokenFromEnvironment(): string | null {
  const token = process.env[API_TOKEN_ENV_VAR]

  if (typeof token !== 'string' || token.trim() === '') {
    return null
  }

  return token.trim()
}
