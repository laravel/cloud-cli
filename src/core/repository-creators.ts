import type { RunResult } from './git.js'
import type { SourceProvider } from './source-providers.js'
import { SOURCE_PROVIDER_LABELS, SOURCE_PROVIDERS } from './source-providers.js'

/**
 * Creating a repository from here, which only works through a provider's own CLI. Port of
 * `SourceProviders\CreatesRepositories` and its two implementations.
 *
 * Self-hosted GitLab is missing on purpose: with no remote yet there is no host to point `glab`
 * at, so there is nothing to ask.
 */

export type RepositoryCreator = {
  provider: SourceProvider
  label: string
  /** Named in the failure when it will not say who the account is. */
  cli: string
  owners: () => Promise<string[]>
  createRepository: (name: string, owner: string, isPrivate: boolean) => Promise<RunResult>
}

type Definition = {
  provider: SourceProvider
  cli: string
  /** Proves the CLI is signed in; the exit code is the whole answer. */
  authArgs: string[]
  owners: () => Promise<string[]>
  createArgs: (name: string, owner: string, isPrivate: boolean) => string[]
}

const DEFINITIONS: Definition[] = [
  {
    provider: SOURCE_PROVIDERS.github,
    cli: 'gh',
    authArgs: ['auth', 'status'],
    owners: async () => {
      const user = await json(['gh', 'api', 'user'])
      const organizations = await json(['gh', 'api', 'user/orgs', '--paginate'])

      return names(user, organizations, 'login')
    },
    createArgs: (name, owner, isPrivate) => [
      'repo',
      'create',
      `${owner}/${name}`,
      isPrivate ? '--private' : '--public',
      '--source',
      '.',
      '--remote',
      'origin',
    ],
  },
  {
    provider: SOURCE_PROVIDERS.gitlab,
    cli: 'glab',
    authArgs: ['auth', 'status'],
    owners: async () => {
      const user = await json(['glab', 'api', 'user'])
      // Developer is the lowest role that can be granted project creation in a group.
      const groups = await json(['glab', 'api', 'groups?min_access_level=30', '--paginate'])

      return names(user, groups, 'username', 'full_path')
    },
    createArgs: (name, owner, isPrivate) => [
      'repo',
      'create',
      `${owner}/${name}`,
      // GitLab projects default to internal, so visibility is always explicit.
      isPrivate ? '--private' : '--public',
      '--remoteName',
      'origin',
    ],
  },
]

/** Whichever providers have a CLI installed and signed in right now. */
export async function repositoryCreators(): Promise<RepositoryCreator[]> {
  const available = await Promise.all(
    DEFINITIONS.map(async (definition) => ((await usable(definition)) ? definition : null)),
  )

  return available.filter((definition) => definition !== null).map(toCreator)
}

const toCreator = (definition: Definition): RepositoryCreator => ({
  provider: definition.provider,
  label: SOURCE_PROVIDER_LABELS[definition.provider],
  cli: definition.cli,
  owners: definition.owners,
  createRepository: (name, owner, isPrivate) =>
    exec(definition.cli, definition.createArgs(name, owner, isPrivate)),
})

async function usable(definition: Definition): Promise<boolean> {
  if (!(await exec('which', [definition.cli])).ok) {
    return false
  }

  return (await exec(definition.cli, definition.authArgs)).ok
}

async function exec(command: string, args: readonly string[]): Promise<RunResult> {
  const { execa } = await import('execa')
  const result = await execa(command, [...args], { reject: false })

  return {
    ok: result.exitCode === 0,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
    exitCode: result.exitCode ?? 1,
  }
}

/** A failed call is no accounts rather than an error: the caller has a message for an empty list. */
async function json(command: readonly string[]): Promise<unknown> {
  const [binary = '', ...args] = command
  const result = await exec(binary, args)

  if (!result.ok) {
    return null
  }

  try {
    return JSON.parse(result.stdout)
  } catch {
    return null
  }
}

/** The signed-in account first, then every organisation or group it can create under. */
function names(user: unknown, group: unknown, userKey: string, groupKey = userKey): string[] {
  const self = stringAt(user, userKey)
  const rest = Array.isArray(group)
    ? group.map((item) => stringAt(item, groupKey)).filter((value) => value !== null)
    : []

  return [...new Set([...(self === null ? [] : [self]), ...rest])]
}

function stringAt(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }

  const found = (value as Record<string, unknown>)[key]

  return typeof found === 'string' && found !== '' ? found : null
}
