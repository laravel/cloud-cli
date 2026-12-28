import { Config, Plugin } from '@oclif/core'
import { runCommand } from '@oclif/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { forgetChosenToken } from '../../src/core/token.js'
import { COMMANDS } from '../../src/index.js'
import { stubApi, type RecordedRequest, type StubRoutes } from './stub-api.js'

/**
 * Runs a command the way a script would: headless, against a stub API, and reports what came back
 * on stdout together with what went out on the wire.
 *
 * Both halves matter and only one of them used to be checked. `audit:models` compares a model's
 * keys against the fields it publishes; nothing looked at a **request body**, which is where every
 * expensive bug here has been — `websocket-cluster:create` omitting a required `type`,
 * `min_replicas` going out as `"3"`, a managed queue sending a field the API prohibits.
 */

export type CloudRun = {
  /** Every line of JSON stdout carried, parsed. Commands may emit more than one. */
  json: unknown[]
  /** The first, which is what a caller reading `--json` gets. */
  payload: unknown
  stdout: string
  stderr: string
  /** Parsed from stderr, which is where a failure's JSON goes. */
  error: { error?: boolean; message?: string; code?: string } | undefined
  exitCode: number
  requests: RecordedRequest[]
  /** Requests no route answered. A 404 in the run, and a named failure in the assertion. */
  unmatched: RecordedRequest[]
  to(route: string): RecordedRequest[]
  /** A JSON file the command wrote, read relative to the throwaway working directory. */
  written(path: string): unknown
  /** A file the command wrote, as text, or null when it wrote none. */
  text(path: string): string | null
  /** The token store the run left behind, parsed, or null when there is none. */
  config(): unknown
}

/** Captured before anything changes directory; oclif loads its command map relative to this. */
const ROOT = process.cwd()

/**
 * One throwaway root per test process, with a directory per run inside it, and nothing removed
 * until the process ends.
 *
 * Removing a run's directory as soon as it finished broke the next run that needed a lazily
 * imported module: Vite's esbuild service inherits the working directory it was spawned in, so
 * deleting that directory killed the service and the restart failed with `ENOENT` on a binary
 * that was plainly there. The directories are small and the process is short.
 */
const SCRATCH = mkdtempSync(join(tmpdir(), 'cloud-cli-test-'))

let runs = 0

process.on('exit', () => rmSync(SCRATCH, { recursive: true, force: true }))

/**
 * `HOME` is redirected at a throwaway directory for the length of the run: the config store reads
 * `HOME` and nothing else (never `XDG_CONFIG_HOME`), so this is what keeps a test off the
 * developer's own token file. `LARAVEL_CLOUD_TOKEN` outranks anything stored either way.
 *
 * **And so is the working directory.** Commands read and write the tree they are run in —
 * `repo:config` writes `.cloud/config.json`, `application:create` reads the git remote,
 * `managed-queue:create` looks for a `composer.json`. Running in the repo let one test drop a
 * local config into it, which the next test's application resolver would then have read.
 */
export async function runCloud(
  args: readonly string[],
  routes: StubRoutes = {},
  options: {
    git?: boolean
    /** Checked out with a commit on it, since a repo with no commits has no current branch. */
    branch?: string
    repo?: string
    tokens?: readonly string[]
    stdin?: string
    /** Writes `stdin` only after this many milliseconds, as `op read` does while it asks for Touch ID. */
    stdinAfter?: number
    files?: Record<string, string>
    /** Extra variables, given the stub's base URL, for hosts other than the API it can stand in for. */
    env?: (stub: string) => Record<string, string>
  } = {},
): Promise<CloudRun> {
  const api = await stubApi(routes)
  const home = join(SCRATCH, String(++runs))
  const previous = { ...process.env }

  mkdirSync(home, { recursive: true })

  // The checkout a command inspects: `ship` decides what to offer from the runtime it finds here.
  for (const [name, contents] of Object.entries(options.files ?? {})) {
    mkdirSync(dirname(join(home, name)), { recursive: true })
    writeFileSync(join(home, name), contents)
  }

  // `repo:config` writes at the git root and says so when there is not one; `deploy` and `ship`
  // refuse to run without an origin remote, which is where the repository name comes from.
  if (options.git === true || options.repo !== undefined || options.branch !== undefined) {
    execFileSync('git', ['init', '--quiet'], { cwd: home })
  }

  if (options.branch !== undefined) {
    execFileSync('git', ['checkout', '--quiet', '-b', options.branch], { cwd: home })
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '--quiet',
        '--allow-empty',
        '-m',
        'init',
      ],
      { cwd: home },
    )
  }

  if (options.repo !== undefined) {
    execFileSync('git', ['remote', 'add', 'origin', `https://github.com/${options.repo}.git`], {
      cwd: home,
    })
  }

  // A non-default `CLOUD_BASE_URL` gets its own file keyed by host, which is how staging tokens
  // stay off production — and the stub is a non-default base URL like any other.
  const configFile = join(
    home,
    '.config',
    'cloud',
    `${new URL(api.baseUrl).host.replaceAll('.', '-')}-config.json`,
  )

  // `auth:token` reads the stored file rather than the environment variable, so a test about it
  // has to write one.
  if (options.tokens !== undefined) {
    mkdirSync(join(home, '.config', 'cloud'), { recursive: true })
    writeFileSync(configFile, JSON.stringify({ api_tokens: [...options.tokens] }))
  }

  // The choice outlives a command on purpose, but each run here stands for a separate process.
  forgetChosenToken()
  // oclif keeps what it read from stdin for the life of the process.
  delete (globalThis as { oclif?: { stdinCache?: string } }).oclif?.stdinCache

  const wasIn = process.cwd()

  process.env.HOME = home
  process.env.CLOUD_BASE_URL = api.baseUrl
  Object.assign(process.env, options.env?.(api.baseUrl) ?? {})
  // The variable outranks the stored file, so a test about stored tokens must not set it.
  if (options.tokens === undefined) {
    process.env.LARAVEL_CLOUD_TOKEN = 'test-token'
  } else {
    delete process.env.LARAVEL_CLOUD_TOKEN
  }

  process.chdir(home)

  const stdin = Object.getOwnPropertyDescriptor(process, 'stdin')

  if (options.stdin !== undefined) {
    Object.defineProperty(process, 'stdin', {
      value:
        options.stdinAfter === undefined
          ? Readable.from([Buffer.from(options.stdin)])
          : slowly(options.stdin, options.stdinAfter),
      configurable: true,
    })
  }

  try {
    const result = await runCommand(
      [...args.map(quoted), '--json', '--no-interaction'],
      await sourceConfig(),
    )

    const json = result.stdout
      .split('\n')
      .filter((line) => line.trim().startsWith('{') || line.trim().startsWith('['))
      .map((line) => JSON.parse(line) as unknown)

    // openapi-fetch leaves a path parameter it was never given in the URL as `{name}`, and every
    // route pattern matches it, so `params: {}` would otherwise pass any test that names the route.
    const unfilled = api.requests.filter((request) =>
      /\{[^/}]*\}/.test(decodeURIComponent(request.path)),
    )

    if (unfilled.length > 0) {
      throw new Error(
        `A request went out with an unfilled path parameter: ${unfilled
          .map((request) => `${request.method} ${decodeURIComponent(request.path)}`)
          .join(', ')}`,
      )
    }

    return {
      json,
      payload: json[0],
      stdout: result.stdout,
      stderr: result.stderr,
      error: firstJson(result.stderr),
      exitCode: exitCodeOf(result.error as Parameters<typeof exitCodeOf>[0]),
      requests: api.requests,
      unmatched: api.unmatched,
      to: (route) => api.to(route),
      written: (file) => JSON.parse(readFileSync(join(home, file), 'utf8')) as unknown,
      text: (file) =>
        existsSync(join(home, file)) ? readFileSync(join(home, file), 'utf8') : null,
      config: () =>
        existsSync(configFile) ? (JSON.parse(readFileSync(configFile, 'utf8')) as unknown) : null,
    }
  } finally {
    if (stdin !== undefined) {
      Object.defineProperty(process, 'stdin', stdin)
    }

    process.chdir(wasIn)
    process.env = previous
    await api.close()
  }
}

/**
 * oclif maps `commands.target` back to `src` only when it manages to register tsx, and otherwise
 * falls back to `dist` without a word, so tests checked the last build. Handing the root plugin
 * the commands Vite imported from `src` skips that lookup, and building its manifest from them
 * means a stale `oclif.manifest.json` can't disagree either.
 */
export async function sourceConfig(): Promise<Config> {
  const root = new Plugin({ root: ROOT, isRoot: true, ignoreManifest: true })

  // Private in oclif's types; `loadCommandsFromTarget` returns it as-is once it is set.
  Object.assign(root, { commandCache: COMMANDS })
  await root.load()

  return Config.load({ root: ROOT, plugins: new Map([[root.name, root]]) })
}

/**
 * `@oclif/test` joins the argv array back into one string and re-splits it shell-style, so
 * `--build-command=npm run build` arrives as three arguments and the command reports two it did
 * not expect. Quoting here keeps a test's argv list meaning what it says.
 */
function quoted(argument: string): string {
  if (!/\s/.test(argument) || argument.includes('"')) {
    return argument
  }

  const split = argument.indexOf('=')

  return split === -1
    ? `"${argument}"`
    : `${argument.slice(0, split)}="${argument.slice(split + 1)}"`
}

/** `this.exit(0)` throws too, so an absent error is the only thing that means zero. */
function exitCodeOf(
  error: (Error & { oclif?: { exit?: number } | undefined }) | undefined,
): number {
  if (error === undefined) {
    return 0
  }

  return error.oclif?.exit ?? 1
}

function firstJson(text: string): CloudRun['error'] {
  const line = text.split('\n').find((candidate) => candidate.trim().startsWith('{'))

  return line === undefined ? undefined : (JSON.parse(line) as CloudRun['error'])
}

/**
 * Asserts the run worked, and says why it did not.
 *
 * A failed run emits no payload, so every later assertion in the test reads as "expected undefined
 * to be …" and says nothing about the cause. This puts the exit code, the stderr JSON, and the
 * requests that did and did not reach a route into the failure instead.
 */
export function succeeded(run: CloudRun): CloudRun {
  if (run.exitCode === 0) {
    return run
  }

  const trail = run.requests.map((request) => `${request.method} ${request.path}`)
  const missing = run.unmatched.map((request) => `${request.method} ${request.path}`)

  throw new Error(
    [
      `The command exited ${run.exitCode}.`,
      run.stderr.trim() === '' ? '' : `stderr: ${run.stderr.trim()}`,
      `requests: ${trail.join(', ') || 'none'}`,
      missing.length === 0 ? '' : `no route for: ${missing.join(', ')}`,
    ]
      .filter((line) => line !== '')
      .join('\n'),
  )
}

function slowly(text: string, after: number): Readable {
  const stream = new Readable({ read: () => {} })

  setTimeout(() => {
    stream.push(Buffer.from(text))
    stream.push(null)
  }, after)

  return stream
}
