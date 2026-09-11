import { remoteHost, remoteRepo } from './git.js'

/**
 * Turns a repository's `owner/name` into a browsable URL.
 *
 * The API does not say which provider an application uses, so the only hint is the origin remote
 * in the current directory — and only when it points at the same repository. Anything else falls
 * back to GitHub and may well be wrong. This mirrors `SourceProviderManager::forRepository`,
 * including that caveat; both can go once the repository attributes carry the provider.
 */

export const SOURCE_PROVIDERS = {
  github: 'github',
  gitlab: 'gitlab',
  gitlabSelfHosted: 'gitlab_self_hosted',
  bitbucket: 'bitbucket',
} as const

export type SourceProvider = (typeof SOURCE_PROVIDERS)[keyof typeof SOURCE_PROVIDERS]

const HOSTS: Record<string, SourceProvider> = {
  'github.com': SOURCE_PROVIDERS.github,
  'gitlab.com': SOURCE_PROVIDERS.gitlab,
  'bitbucket.org': SOURCE_PROVIDERS.bitbucket,
}

const BASE_URLS: Record<SourceProvider, string> = {
  [SOURCE_PROVIDERS.github]: 'https://github.com',
  [SOURCE_PROVIDERS.gitlab]: 'https://gitlab.com',
  [SOURCE_PROVIDERS.bitbucket]: 'https://bitbucket.org',
  // Resolved from the remote host at call time; never reached via host detection, since
  // self-hosted GitLab has no fixed host to match on.
  [SOURCE_PROVIDERS.gitlabSelfHosted]: '',
}

/** The provider behind the current directory's origin remote, if the host is recognised. */
export async function detectProvider(): Promise<SourceProvider | null> {
  const host = await remoteHost()

  return host === null ? null : (HOSTS[host] ?? null)
}

export async function repositoryUrl(repositoryFullName: string): Promise<string> {
  const provider = repositoryFullName === (await remoteRepo()) ? await detectProvider() : null

  const baseUrl = BASE_URLS[provider ?? SOURCE_PROVIDERS.github]

  return `${baseUrl}/${repositoryFullName}`
}
