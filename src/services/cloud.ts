export const API_TOKEN_ENV_VAR = 'LARAVEL_CLOUD_TOKEN'
export const DEFAULT_URL = 'https://cloud.laravel.com'

/** Mirrors `Cloud::baseUrl()` — a bare host in CLOUD_BASE_URL is assumed to be https. */
export function baseUrl(): string {
  const configured = process.env.CLOUD_BASE_URL?.trim()

  if (!configured) {
    return DEFAULT_URL
  }

  return /^https?:\/\//.test(configured) ? configured : `https://${configured}`
}

export function apiBaseUrl(): string {
  return `${baseUrl()}/api`
}

/** Mirrors `Cloud::apiTokenFromEnvironment()` — an empty or blank value counts as unset. */
export function apiTokenFromEnvironment(): string | null {
  const token = process.env[API_TOKEN_ENV_VAR]

  if (typeof token !== 'string' || token.trim() === '') {
    return null
  }

  return token.trim()
}
