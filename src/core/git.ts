import { basename } from 'node:path'

export type RunResult = { ok: boolean; stdout: string; stderr: string; exitCode: number }

async function run(args: readonly string[]): Promise<RunResult> {
  // Imported here rather than at the top: `remote-repo.ts` pulls this module in statically, and
  // that is enough to put execa on every command's startup path.
  const { execa } = await import('execa')
  const result = await execa('git', args, { reject: false, timeout: 10_000 })

  return {
    ok: result.exitCode === 0,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
    exitCode: result.exitCode ?? 1,
  }
}

export async function isRepo(): Promise<boolean> {
  return (await run(['rev-parse', '--is-inside-work-tree'])).ok
}

export async function getRoot(): Promise<string | null> {
  const result = await run(['rev-parse', '--show-toplevel'])

  return result.ok ? result.stdout : null
}

/** Null outside a repository, where nothing could commit the file anyway. */
export async function isIgnored(path: string): Promise<boolean | null> {
  const result = await run(['check-ignore', '--quiet', path])

  return result.exitCode === 0 ? true : result.exitCode === 1 ? false : null
}

/** The branch this checkout is on, which is how an environment is inferred. */
export async function currentBranch(): Promise<string | null> {
  const result = await run(['rev-parse', '--abbrev-ref', 'HEAD'])

  return result.ok && result.stdout !== '' && result.stdout !== 'HEAD' ? result.stdout : null
}

export async function remoteUrl(): Promise<string | null> {
  const result = await run(['remote', 'get-url', 'origin'])

  return result.ok && result.stdout !== '' ? result.stdout : null
}

/** `owner/repo`, from either an ssh or https remote. Empty string when there is no remote. */
export async function remoteRepo(): Promise<string> {
  const url = await remoteUrl()

  if (url === null) {
    return ''
  }

  const path = url.includes('://')
    ? (url.split('://')[1] ?? '').split('/').slice(1).join('/')
    : (url.split(':').slice(1).join(':') ?? '')

  return path.replace(/\.git$/, '')
}

/** The host the origin remote points at — how one provider is told from another. */
export async function remoteHost(): Promise<string | null> {
  const url = await remoteUrl()

  if (url === null) {
    return null
  }

  const raw = url.includes('://')
    ? (url.split('://')[1] ?? '').split('@').pop()?.split('/')[0]
    : url.split(':')[0]?.split('@').pop()

  // Ports are not part of the host we match on.
  const host = (raw ?? '').split(':')[0]?.toLowerCase() ?? ''

  return host === '' ? null : host
}

export const hasRemote = async (): Promise<boolean> => (await remoteUrl()) !== null

export const initRepo = async (): Promise<boolean> => (await run(['init'])).ok

/** What a new repository is offered as a name. */
export const currentDirectoryName = (): string => basename(process.cwd())

export const addAll = async (): Promise<boolean> => (await run(['add', '-A'])).ok

export const commit = (message: string): Promise<RunResult> => run(['commit', '-m', message])

export const push = (): Promise<RunResult> => run(['push', '-u', 'origin', 'HEAD'])

/**
 * A fresh repository on GitHub, cloned to `path`. Cloud creates starter kit repositories private,
 * so the GitHub CLI's credentials go first when it is signed in; plain `git` falls back on whatever
 * credential helper is set up.
 */
export async function cloneGitHubRepository(repository: string, path: string): Promise<RunResult> {
  const { execa } = await import('execa')
  const signedIn = (await execa('gh', ['auth', 'status'], { reject: false })).exitCode === 0

  const [command, args] = signedIn
    ? ['gh', ['repo', 'clone', repository, path]]
    : ['git', ['clone', `https://github.com/${repository}.git`, path]]

  // Minutes, not git's usual ten seconds: a starter kit is a whole application.
  const result = await execa(command, args, { reject: false, timeout: 300_000 })

  return {
    ok: result.exitCode === 0,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
    exitCode: result.exitCode ?? 1,
  }
}
