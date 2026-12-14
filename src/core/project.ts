import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

/**
 * What the checkout is: which runtime Cloud will build it on, which framework it uses, and what it
 * depends on. Everything that has to know whether it is looking at Laravel, Django or Hono asks
 * this, rather than opening `composer.json` or `package.json` itself.
 *
 * The signals are the ones https://cloud.laravel.com/docs/runtimes lists, so the answer is what
 * Cloud will conclude from the same files.
 */

export type Runtime = 'php' | 'node' | 'bun' | 'deno' | 'go' | 'python' | 'ruby' | 'rust'

export type Framework =
  | 'laravel'
  | 'laravel-go'
  | 'laravel-rust'
  | 'symfony'
  | 'nextjs'
  | 'nuxt'
  | 'tanstack-start'
  | 'express'
  | 'hono'
  | 'django'
  | 'fastapi'
  | 'flask'
  | 'rails'
  | 'axum'
  | 'actix'
  | 'rocket'
  | 'warp'

export type Project = {
  root: string
  runtime: Runtime
  framework: Framework | null
  /** Every dependency, dev ones included. Python names are PEP 503 normalized. */
  packages: ReadonlySet<string>
  /**
   * The version the checkout pins: Go's `go` directive, Python's `.python-version` or
   * `requires-python`. Null everywhere else, Ruby and Rust included, though Cloud reads theirs
   * from the checkout too.
   */
  version: string | null
}

/**
 * First match wins. Meta-frameworks come before what they are built on, so a Next.js app that
 * also pulls in Express is still a Next.js app.
 */
const FRAMEWORKS: Record<
  'php' | 'go' | 'js' | 'python' | 'ruby' | 'rust',
  ReadonlyArray<[Framework, readonly string[]]>
> = {
  php: [
    ['laravel', ['laravel/framework']],
    ['symfony', ['symfony/framework-bundle']],
  ],
  go: [['laravel-go', ['go.laravel.com']]],
  js: [
    ['nextjs', ['next']],
    ['nuxt', ['nuxt']],
    ['tanstack-start', ['@tanstack/react-start', '@tanstack/solid-start']],
    ['hono', ['hono', '@hono/hono']],
    ['express', ['express']],
  ],
  python: [
    ['django', ['django']],
    ['fastapi', ['fastapi']],
    ['flask', ['flask']],
  ],
  ruby: [['rails', ['rails', 'railties']]],
  rust: [
    ['laravel-rust', ['laravel-rust']],
    ['axum', ['axum']],
    ['actix', ['actix-web']],
    ['rocket', ['rocket']],
    ['warp', ['warp']],
  ],
}

const PYTHON_MANIFESTS = ['pyproject.toml', 'requirements.txt', 'Pipfile', 'setup.py']
const BUN_FILES = ['bun.lock', 'bun.lockb', 'bunfig.toml']
const DENO_FILES = ['deno.json', 'deno.lock']

type Files = Map<string, string | null>

/**
 * One answer per checkout per process. A command that runs another — a `*:list` opening a
 * `*:get` — would otherwise read the same manifests again, and the checkout does not change
 * mid-run.
 */
const detected = new Map<string, Promise<Project | null>>()

/**
 * Where the application lives on disk, which is not always where the command was run.
 *
 * A monorepo is run from the repository root with a subdirectory named, so the project a command
 * inspects for `composer.json`, `.env` and an icon is that subdirectory.
 */
export async function projectRoot(rootDirectory: string | null): Promise<string> {
  if (rootDirectory === null) {
    return process.cwd()
  }

  const { getRoot } = await import('./git.js')

  return join((await getRoot()) ?? process.cwd(), rootDirectory)
}

/**
 * Null when nothing here is something Cloud can build. Each caller decides what that means for
 * it; guessing a runtime would put Laravel questions in front of a Go app, which is the problem
 * this exists to solve.
 */
export function detectProject(root: string): Promise<Project | null> {
  const key = resolve(root)
  let pending = detected.get(key)

  if (pending === undefined) {
    pending = detect(key)
    detected.set(key, pending)
  }

  return pending
}

async function detect(root: string): Promise<Project | null> {
  const files = await readAll(root, [
    'composer.json',
    'go.mod',
    'Cargo.toml',
    'Gemfile',
    ...PYTHON_MANIFESTS,
    '.python-version',
    ...BUN_FILES,
    ...DENO_FILES,
    'package.json',
  ])

  const has = (name: string): boolean => files.get(name) !== null

  // Order matters because most repositories match more than one runtime: a Laravel app carries a
  // `package.json` for Vite, and so does many a Django or Rails app. Server-side manifests go first.
  if (has('composer.json')) {
    return build(root, 'php', composerPackages(files.get('composer.json')), 'php', null)
  }

  if (has('go.mod')) {
    const goMod = files.get('go.mod') ?? ''

    return build(root, 'go', goModules(goMod), 'go', goDirective(goMod))
  }

  if (has('Cargo.toml')) {
    return build(root, 'rust', await cargoCrates(files.get('Cargo.toml')), 'rust', null)
  }

  if (has('Gemfile')) {
    return build(root, 'ruby', gems(files.get('Gemfile') ?? ''), 'ruby', null)
  }

  if (PYTHON_MANIFESTS.some(has)) {
    const { packages, requiresPython } = await pythonPackages(files)

    return build(root, 'python', packages, 'python', pythonVersion(files) ?? requiresPython)
  }

  const npm = npmPackages(files.get('package.json'))

  if (BUN_FILES.some(has)) {
    return build(root, 'bun', npm, 'js', null)
  }

  if (DENO_FILES.some(has)) {
    return build(
      root,
      'deno',
      new Set([...npm, ...denoImports(files.get('deno.json'))]),
      'js',
      null,
    )
  }

  if (has('package.json')) {
    return build(root, 'node', npm, 'js', null)
  }

  return null
}

function build(
  root: string,
  runtime: Runtime,
  packages: ReadonlySet<string>,
  family: keyof typeof FRAMEWORKS | null,
  version: string | null,
): Project {
  const framework =
    family === null
      ? null
      : (FRAMEWORKS[family].find(([, markers]) =>
          markers.some((name) => packages.has(name)),
        )?.[0] ?? null)

  return { root, runtime, framework, packages, version }
}

/**
 * Whether the app can talk to a Cloud WebSocket cluster: Reverb, or one of the Pusher server SDKs
 * the WebSockets docs name for each stack. Package names never collide across runtimes (Composer's
 * always have a vendor), so one list serves them all.
 */
export const speaksPusher = (project: Project | null): boolean =>
  [...(project?.packages ?? [])].some(
    (name) => PUSHER_SDKS.has(name) || name.startsWith('github.com/pusher/pusher-http-go'),
  )

const PUSHER_SDKS = new Set(['laravel/reverb', 'pusher/pusher-php-server', 'pusher'])

async function readAll(root: string, names: readonly string[]): Promise<Files> {
  const contents = await Promise.all(
    names.map((name) => readFile(join(root, name), 'utf8').catch(() => null)),
  )

  return new Map(names.map((name, index) => [name, contents[index] ?? null]))
}

/** A manifest nobody can parse still says which runtime this is; it just names no packages. */
function json(contents: string | null | undefined): Record<string, unknown> {
  if (contents === null || contents === undefined) {
    return {}
  }

  try {
    return table(JSON.parse(contents))
  } catch {
    return {}
  }
}

const table = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

const keys = (...values: unknown[]): string[] =>
  values.flatMap((value) => Object.keys(table(value)))

function composerPackages(contents: string | null | undefined): Set<string> {
  const manifest = json(contents)

  return new Set(keys(manifest.require, manifest['require-dev']))
}

function npmPackages(contents: string | null | undefined): Set<string> {
  const manifest = json(contents)

  return new Set(keys(manifest.dependencies, manifest.devDependencies))
}

/** `npm:hono@^4` and `jsr:@hono/hono@^4` name packages; a URL import names nothing. */
function denoImports(contents: string | null | undefined): Set<string> {
  const names = Object.values(table(json(contents).imports)).flatMap((specifier) => {
    const match =
      typeof specifier === 'string' ? /^(?:npm|jsr):(@[^/@]+\/[^/@]+|[^/@]+)/.exec(specifier) : null

    return match?.[1] === undefined ? [] : [match[1]]
  })

  return new Set(names)
}

const goDirective = (contents: string): string | null => /^go\s+(\S+)/m.exec(contents)?.[1] ?? null

function goModules(contents: string): Set<string> {
  const modules = new Set<string>()
  let inBlock = false

  for (const raw of contents.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim()

    if (inBlock) {
      if (line === ')') {
        inBlock = false
      } else if (line !== '') {
        modules.add(line.split(/\s+/)[0] ?? '')
      }

      continue
    }

    if (/^require\s*\($/.test(line)) {
      inBlock = true

      continue
    }

    const single = /^require\s+(\S+)/.exec(line)

    if (single?.[1] !== undefined) {
      modules.add(single[1])
    }
  }

  modules.delete('')

  return modules
}

/** `gem 'rails', '~> 8.0'` and `gem "puma"`; a gem named only through a variable names nothing. */
const gems = (contents: string): Set<string> =>
  new Set(
    [...contents.matchAll(/^\s*gem\s*\(?\s*['"]([^'"]+)['"]/gm)].flatMap((match) => match[1] ?? []),
  )

/** A workspace root lists its shared crates under `[workspace.dependencies]`. */
async function cargoCrates(contents: string | null | undefined): Promise<Set<string>> {
  const manifest = await toml(contents)

  return new Set(
    keys(
      manifest.dependencies,
      manifest['dev-dependencies'],
      manifest['build-dependencies'],
      table(manifest.workspace).dependencies,
    ),
  )
}

/** PEP 503, so `Django`, `django` and `DJANGO` are one package, as are `psycopg2_binary` and `psycopg2-binary`. */
const normalize = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-')

function requirementName(requirement: string): string | null {
  const match = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(requirement)

  return match?.[1] === undefined ? null : normalize(match[1])
}

const requirementNames = (requirements: readonly string[]): string[] =>
  requirements.flatMap((requirement) => requirementName(requirement) ?? [])

/** Options (`-r`, `-e`), comments and bare URLs are not packages. */
function requirementsTxt(contents: string): string[] {
  const lines = contents
    .split('\n')
    .map((line) => line.replace(/\s+#.*$/, '').trim())
    .filter((line) => line !== '' && !/^[#-]/.test(line) && !/^[a-z+]+:\/\//i.test(line))

  return requirementNames(lines)
}

/**
 * `setup.py` is code, so it says this is Python and nothing about what it needs. Every other
 * manifest present contributes, since a project often has more than one.
 */
async function pythonPackages(
  files: Files,
): Promise<{ packages: Set<string>; requiresPython: string | null }> {
  const packages = new Set(requirementsTxt(files.get('requirements.txt') ?? ''))
  const pyproject = await toml(files.get('pyproject.toml'))
  const pipfile = await toml(files.get('Pipfile'))
  const project = table(pyproject.project)
  const poetry = table(table(pyproject.tool).poetry)

  const found = [
    ...requirementNames(strings(project.dependencies)),
    ...Object.values(table(project['optional-dependencies'])).flatMap((group) =>
      requirementNames(strings(group)),
    ),
    ...Object.values(table(pyproject['dependency-groups'])).flatMap((group) =>
      requirementNames(strings(group)),
    ),
    ...keys(
      poetry.dependencies,
      poetry['dev-dependencies'],
      ...Object.values(table(poetry.group)).map((group) => table(group).dependencies),
    )
      .filter((name) => name !== 'python')
      .map(normalize),
    ...keys(pipfile.packages, pipfile['dev-packages']).map(normalize),
  ]

  for (const name of found) {
    packages.add(name)
  }

  const requiresPython = project['requires-python']

  return {
    packages,
    requiresPython: typeof requiresPython === 'string' ? requiresPython : null,
  }
}

/** Only projects that have a TOML manifest pay for the parser. */
async function toml(contents: string | null | undefined): Promise<Record<string, unknown>> {
  if (contents === null || contents === undefined) {
    return {}
  }

  const { parse } = await import('smol-toml')

  try {
    return table(parse(contents))
  } catch {
    return {}
  }
}

function pythonVersion(files: Files): string | null {
  const first = (files.get('.python-version') ?? '')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '' && !line.startsWith('#'))

  return first ?? null
}
