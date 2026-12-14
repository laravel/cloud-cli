import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { detectProject, speaksPusher } from '../../src/core/project.js'

function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'cloud-project-'))

  for (const [name, contents] of Object.entries(files)) {
    writeFileSync(join(root, name), contents)
  }

  return root
}

const packageJson = (dependencies: Record<string, string>, devDependencies = {}): string =>
  JSON.stringify({ dependencies, devDependencies })

describe('detectProject', () => {
  it('finds nothing in a directory Cloud cannot build', async () => {
    expect(await detectProject(checkout({ 'README.md': '# hi' }))).toBeNull()
  })

  it('reads a checkout once per process, however its path is spelled', async () => {
    const root = checkout({ 'composer.json': '{}' })
    const first = await detectProject(root)

    writeFileSync(join(root, 'go.mod'), 'module example.com/app\n')
    rmSync(join(root, 'composer.json'))

    expect(await detectProject(`${root}/`)).toBe(first)
    expect(await detectProject(join(root, 'sub', '..'))).toBe(first)
  })

  describe('php', () => {
    it('detects Laravel over the package.json it carries for Vite', async () => {
      const project = await detectProject(
        checkout({
          'composer.json': JSON.stringify({
            require: { php: '^8.2', 'laravel/framework': '^12.0' },
            'require-dev': { 'laravel/pint': '^1.0' },
          }),
          'package.json': packageJson({}, { vite: '^7.0' }),
          'package-lock.json': '{}',
        }),
      )

      expect(project).toMatchObject({ runtime: 'php', framework: 'laravel', version: null })
      expect([...(project?.packages ?? [])]).toEqual(['php', 'laravel/framework', 'laravel/pint'])
    })

    it('detects Symfony', async () => {
      const project = await detectProject(
        checkout({
          'composer.json': JSON.stringify({ require: { 'symfony/framework-bundle': '7.3.*' } }),
        }),
      )

      expect(project).toMatchObject({ runtime: 'php', framework: 'symfony' })
    })

    it('is still PHP when composer.json cannot be parsed', async () => {
      const project = await detectProject(checkout({ 'composer.json': '{ nope' }))

      expect(project).toMatchObject({ runtime: 'php', framework: null })
      expect(project?.packages.size).toBe(0)
    })
  })

  describe('javascript', () => {
    it('is Node when package.json is all there is', async () => {
      const project = await detectProject(
        checkout({
          'package.json': packageJson({ next: '15.0.0', react: '19.0.0' }),
          'package-lock.json': '{}',
        }),
      )

      expect(project).toMatchObject({ runtime: 'node', framework: 'nextjs' })
    })

    it('prefers the meta-framework over the server it is built on', async () => {
      const project = await detectProject(
        checkout({ 'package.json': packageJson({ express: '^5.0', nuxt: '^4.0' }) }),
      )

      expect(project?.framework).toBe('nuxt')
    })

    it.each(['bun.lock', 'bun.lockb', 'bunfig.toml'])('is Bun with %s', async (file) => {
      const project = await detectProject(
        checkout({ [file]: '', 'package.json': packageJson({ hono: '^4.0' }) }),
      )

      expect(project).toMatchObject({ runtime: 'bun', framework: 'hono' })
    })

    it('reads Deno imports from npm and jsr', async () => {
      const project = await detectProject(
        checkout({
          'deno.json': JSON.stringify({
            imports: {
              hono: 'jsr:@hono/hono@^4.6',
              start: 'npm:@tanstack/react-start@^1.0',
              std: 'https://deno.land/std/mod.ts',
            },
          }),
        }),
      )

      expect(project?.runtime).toBe('deno')
      expect([...(project?.packages ?? [])]).toEqual(['@hono/hono', '@tanstack/react-start'])
      expect(project?.framework).toBe('tanstack-start')
    })

    it('is Deno with only a lockfile', async () => {
      const project = await detectProject(checkout({ 'deno.lock': '{}' }))

      expect(project).toMatchObject({ runtime: 'deno', framework: null })
    })

    it('does not treat a Bun project with a deno.json as Deno', async () => {
      const project = await detectProject(checkout({ 'bun.lock': '', 'deno.json': '{}' }))

      expect(project?.runtime).toBe('bun')
    })
  })

  describe('go', () => {
    it('reads the go directive and both require forms', async () => {
      const project = await detectProject(
        checkout({
          'go.mod': [
            'module example.com/app',
            '',
            'go 1.25',
            '',
            'require github.com/lib/pq v1.10.9',
            '',
            'require (',
            '\tgithub.com/jackc/pgx/v5 v5.7.1',
            '\tgolang.org/x/text v0.21.0 // indirect',
            ')',
          ].join('\n'),
          'package.json': packageJson({ tailwindcss: '^4.0' }),
        }),
      )

      expect(project).toMatchObject({ runtime: 'go', framework: null, version: '1.25' })
      expect([...(project?.packages ?? [])]).toEqual([
        'github.com/lib/pq',
        'github.com/jackc/pgx/v5',
        'golang.org/x/text',
      ])
    })

    it('recognizes Laravel Go by its framework module', async () => {
      const project = await detectProject(
        checkout({ 'go.mod': 'module app\n\ngo 1.27\n\nrequire go.laravel.com v0.3.1\n' }),
      )

      expect(project).toMatchObject({ runtime: 'go', framework: 'laravel-go' })
    })

    it('has no version when go.mod has no directive', async () => {
      const project = await detectProject(checkout({ 'go.mod': 'module example.com/app\n' }))

      expect(project?.version).toBeNull()
    })
  })

  describe('python', () => {
    it('reads requirements.txt, skipping options, comments and URLs', async () => {
      const project = await detectProject(
        checkout({
          'requirements.txt': [
            '# production',
            '-r base.txt',
            '-e .',
            'Django>=5.1  # the framework',
            'psycopg2_binary==2.9.9',
            'celery[redis] ; python_version >= "3.10"',
            'git+https://github.com/example/thing.git#egg=thing',
            '',
          ].join('\n'),
        }),
      )

      expect(project).toMatchObject({ runtime: 'python', framework: 'django' })
      expect([...(project?.packages ?? [])]).toEqual(['django', 'psycopg2-binary', 'celery'])
    })

    it('reads PEP 621 and dependency groups from pyproject.toml', async () => {
      const project = await detectProject(
        checkout({
          'pyproject.toml': [
            '[project]',
            'name = "api"',
            'requires-python = ">=3.12"',
            'dependencies = ["FastAPI>=0.115", "SQLAlchemy"]',
            '',
            '[project.optional-dependencies]',
            'postgres = ["asyncpg"]',
            '',
            '[dependency-groups]',
            'dev = ["pytest", { include-group = "lint" }]',
          ].join('\n'),
        }),
      )

      expect(project).toMatchObject({ runtime: 'python', framework: 'fastapi', version: '>=3.12' })
      expect([...(project?.packages ?? [])]).toEqual(['fastapi', 'sqlalchemy', 'asyncpg', 'pytest'])
    })

    it('reads Poetry, dropping its python entry', async () => {
      const project = await detectProject(
        checkout({
          'pyproject.toml': [
            '[tool.poetry.dependencies]',
            'python = "^3.11"',
            'Flask = "^3.0"',
            '',
            '[tool.poetry.group.dev.dependencies]',
            'pytest = "^8.0"',
          ].join('\n'),
        }),
      )

      expect(project?.framework).toBe('flask')
      expect([...(project?.packages ?? [])]).toEqual(['flask', 'pytest'])
    })

    it('reads a Pipfile', async () => {
      const project = await detectProject(
        checkout({
          Pipfile: ['[packages]', 'django = "*"', '', '[dev-packages]', 'black = "*"'].join('\n'),
        }),
      )

      expect(project?.framework).toBe('django')
      expect([...(project?.packages ?? [])]).toEqual(['django', 'black'])
    })

    it('prefers .python-version over requires-python', async () => {
      const project = await detectProject(
        checkout({
          '.python-version': '# pinned\n3.13.1\n',
          'pyproject.toml': '[project]\nrequires-python = ">=3.12"\n',
        }),
      )

      expect(project?.version).toBe('3.13.1')
    })

    it('is plain Python with only setup.py', async () => {
      const project = await detectProject(checkout({ 'setup.py': 'from setuptools import setup' }))

      expect(project).toMatchObject({ runtime: 'python', framework: null, version: null })
      expect(project?.packages.size).toBe(0)
    })

    it('beats the package.json a Django app carries for its assets', async () => {
      const project = await detectProject(
        checkout({ 'requirements.txt': 'django\n', 'package.json': packageJson({ next: '15' }) }),
      )

      expect(project).toMatchObject({ runtime: 'python', framework: 'django' })
    })

    it('is still Python when pyproject.toml cannot be parsed', async () => {
      const project = await detectProject(checkout({ 'pyproject.toml': '[project\n' }))

      expect(project).toMatchObject({ runtime: 'python', framework: null })
    })
  })

  describe('ruby', () => {
    it('detects Rails over the package.json it carries for assets', async () => {
      const project = await detectProject(
        checkout({
          Gemfile:
            "source 'https://rubygems.org'\n\ngem \"rails\", \"~> 8.0\"\ngem('puma')\n# gem 'skipped'\n",
          'package.json': packageJson({ esbuild: '0' }),
        }),
      )

      expect(project).toMatchObject({ runtime: 'ruby', framework: 'rails', version: null })
      expect([...(project?.packages ?? [])]).toEqual(['rails', 'puma'])
    })

    it('is plain Ruby without Rails', async () => {
      const project = await detectProject(checkout({ Gemfile: "gem 'sinatra'\n" }))

      expect(project).toMatchObject({ runtime: 'ruby', framework: null })
    })
  })

  describe('rust', () => {
    it('reads every dependency table, the workspace one included', async () => {
      const project = await detectProject(
        checkout({
          'Cargo.toml': [
            '[workspace.dependencies]',
            'serde = "1"',
            '[dependencies]',
            'actix-web = "4"',
            'tokio = { version = "1", features = ["full"] }',
            '[dev-dependencies]',
            'insta = "1"',
          ].join('\n'),
          'package.json': packageJson({ vite: '7' }),
        }),
      )

      expect(project).toMatchObject({ runtime: 'rust', framework: 'actix', version: null })
      expect([...(project?.packages ?? [])].sort()).toEqual([
        'actix-web',
        'insta',
        'serde',
        'tokio',
      ])
    })

    it('recognizes Laravel Rust before the web framework under it', async () => {
      const project = await detectProject(
        checkout({ 'Cargo.toml': '[dependencies]\naxum = "0.8"\nlaravel-rust = "0.3"\n' }),
      )

      expect(project).toMatchObject({ runtime: 'rust', framework: 'laravel-rust' })
    })

    it('is still Rust when Cargo.toml cannot be parsed', async () => {
      const project = await detectProject(checkout({ 'Cargo.toml': '[package\n' }))

      expect(project).toMatchObject({ runtime: 'rust', framework: null })
    })
  })
})

describe('speaksPusher', () => {
  it('finds Reverb or a Pusher server SDK in every runtime the docs name', async () => {
    const projects = await Promise.all(
      [
        { 'composer.json': JSON.stringify({ require: { 'laravel/reverb': '^1' } }) },
        { 'composer.json': JSON.stringify({ require: { 'pusher/pusher-php-server': '^7' } }) },
        { 'package.json': packageJson({ pusher: '5' }) },
        { 'requirements.txt': 'pusher\n' },
        { 'go.mod': 'module app\n\nrequire github.com/pusher/pusher-http-go/v5 v5.1.1\n' },
        { Gemfile: 'gem "pusher"\n' },
      ].map((files) => detectProject(checkout(files))),
    )

    expect(projects.map(speaksPusher)).toEqual([true, true, true, true, true, true])
  })

  it('ignores a browser-only client and an app with neither', async () => {
    const clientOnly = await detectProject(
      checkout({ 'package.json': packageJson({ 'pusher-js': '8' }) }),
    )
    const neither = await detectProject(checkout({ Gemfile: "gem 'rails'\n" }))

    expect([clientOnly, neither, null].map(speaksPusher)).toEqual([false, false, false])
  })
})
