import { remoteHost, remoteRepo } from './git.js'

/**
 * The API does not say which provider an application uses, so the only hint is the origin remote
 * in the current directory, and only when it points at the same repository. Anything else falls
 * back to GitHub and may well be wrong. Goes once the repository attributes carry the provider.
 */

export const SOURCE_PROVIDERS = {
  github: 'github',
  githubEnterprise: 'github_enterprise',
  gitlab: 'gitlab',
  gitlabSelfHosted: 'gitlab_self_hosted',
  bitbucket: 'bitbucket',
} as const

export type SourceProvider = (typeof SOURCE_PROVIDERS)[keyof typeof SOURCE_PROVIDERS]

/** How the provider reads when it has to be asked for. */
export const SOURCE_PROVIDER_LABELS: Record<SourceProvider, string> = {
  [SOURCE_PROVIDERS.github]: 'GitHub',
  [SOURCE_PROVIDERS.githubEnterprise]: 'GitHub Enterprise',
  [SOURCE_PROVIDERS.gitlab]: 'GitLab',
  [SOURCE_PROVIDERS.gitlabSelfHosted]: 'GitLab (self-hosted)',
  [SOURCE_PROVIDERS.bitbucket]: 'Bitbucket',
}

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
  // GitHub Enterprise and self-hosted GitLab have no fixed host to match on.
  [SOURCE_PROVIDERS.githubEnterprise]: '',
  [SOURCE_PROVIDERS.gitlabSelfHosted]: '',
}

export async function detectProvider(): Promise<SourceProvider | null> {
  const host = await remoteHost()

  return host === null ? null : (HOSTS[host] ?? null)
}

/** A commit's page. The path differs per provider, which is the only reason these exist. */
const COMMIT_PATH: Record<SourceProvider, string> = {
  [SOURCE_PROVIDERS.github]: 'commit',
  [SOURCE_PROVIDERS.githubEnterprise]: 'commit',
  [SOURCE_PROVIDERS.gitlab]: '-/commit',
  [SOURCE_PROVIDERS.gitlabSelfHosted]: '-/commit',
  [SOURCE_PROVIDERS.bitbucket]: 'commits',
}

const BRANCH_PATH: Record<SourceProvider, string> = {
  [SOURCE_PROVIDERS.github]: 'tree',
  [SOURCE_PROVIDERS.githubEnterprise]: 'tree',
  [SOURCE_PROVIDERS.gitlab]: '-/tree',
  [SOURCE_PROVIDERS.gitlabSelfHosted]: '-/tree',
  [SOURCE_PROVIDERS.bitbucket]: 'branch',
}

export async function commitUrl(repositoryFullName: string, commitHash: string): Promise<string> {
  return `${await repositoryUrl(repositoryFullName)}/${COMMIT_PATH[await providerFor(repositoryFullName)]}/${commitHash}`
}

export async function branchUrl(repositoryFullName: string, branchName: string): Promise<string> {
  return `${await repositoryUrl(repositoryFullName)}/${BRANCH_PATH[await providerFor(repositoryFullName)]}/${branchName}`
}

const providerFor = async (repositoryFullName: string): Promise<SourceProvider> => {
  const provider = repositoryFullName === (await remoteRepo()) ? await detectProvider() : null

  return provider ?? SOURCE_PROVIDERS.github
}

export async function repositoryUrl(repositoryFullName: string): Promise<string> {
  return `${BASE_URLS[await providerFor(repositoryFullName)]}/${repositoryFullName}`
}
