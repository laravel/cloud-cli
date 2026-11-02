import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import {
  commandSuggestions,
  namesOf,
  parseConsoleListing,
  parseDjangoCommands,
  parseRailsTasks,
  rustBinaries,
} from '../../src/core/local-commands.js'

function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'cloud-local-commands-'))

  for (const [name, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), contents)
  }

  return root
}

const ARTISAN = {
  prefix: 'php artisan ',
  commands: {
    migrate: ['--force', '--path=', '--pretend'],
    'migrate:fresh': ['--seed'],
    'queue:work': ['--queue=', '--tries='],
  },
}

describe('commandSuggestions', () => {
  it('offers nothing until the prefix is there', () => {
    expect(commandSuggestions('', ARTISAN)).toEqual([])
    expect(commandSuggestions('php art', ARTISAN)).toEqual([])
    expect(commandSuggestions('npm run build', ARTISAN)).toEqual([])
  })

  it('completes command names, whole list included', () => {
    expect(commandSuggestions('php artisan ', ARTISAN)).toEqual([
      'php artisan migrate',
      'php artisan migrate:fresh',
      'php artisan queue:work',
    ])

    expect(commandSuggestions('php artisan migrate', ARTISAN)).toEqual([
      'php artisan migrate',
      'php artisan migrate:fresh',
    ])
  })

  it('switches to that command’s own options once the name is settled', () => {
    expect(commandSuggestions('php artisan migrate ', ARTISAN)).toEqual([
      'php artisan migrate --force',
      'php artisan migrate --path=',
      'php artisan migrate --pretend',
    ])

    expect(commandSuggestions('php artisan migrate --p', ARTISAN)).toEqual([
      'php artisan migrate --path=',
      'php artisan migrate --pretend',
    ])
  })

  it('keeps the options already typed in front of the one being completed', () => {
    expect(commandSuggestions('php artisan queue:work --tries=3 --q', ARTISAN)).toEqual([
      'php artisan queue:work --tries=3 --queue=',
    ])
  })

  it('offers nothing for a command the local project does not have', () => {
    expect(commandSuggestions('php artisan nope --f', ARTISAN)).toEqual([])
  })

  it('completes scripts under their own prefix, and offers no options after one', () => {
    const npm = { prefix: 'npm run ', commands: { build: [], 'db:migrate': [] } }

    expect(commandSuggestions('npm run ', npm)).toEqual(['npm run build', 'npm run db:migrate'])
    expect(commandSuggestions('npm run db', npm)).toEqual(['npm run db:migrate'])
    expect(commandSuggestions('npm run build --', npm)).toEqual([])
    expect(commandSuggestions('php artisan ', npm)).toEqual([])
  })
})

describe('parseConsoleListing', () => {
  it('reads Artisan and Symfony alike, without the options every command has', () => {
    expect(
      parseConsoleListing({
        commands: [
          {
            name: 'messenger:consume',
            definition: {
              options: {
                limit: { name: '--limit', accept_value: true },
                help: { name: '--help', accept_value: false },
                all: { name: '--all', accept_value: false },
              },
            },
          },
          { name: 'about' },
          { definition: {} },
        ],
      }),
    ).toEqual({ 'messenger:consume': ['--limit=', '--all'], about: [] })
  })
})

describe('parseDjangoCommands', () => {
  it('takes one name per line and nothing else', () => {
    expect(
      parseDjangoCommands(
        'check\ncreatesuperuser\n  migrate  \n\nWarning: something odd\nrunserver\n',
      ),
    ).toEqual({ check: [], createsuperuser: [], migrate: [], runserver: [] })
  })
})

describe('namesOf', () => {
  it('reads package.json scripts and deno.json tasks', () => {
    expect(namesOf({ scripts: { build: 'vite build', start: 'node .' } }, 'scripts')).toEqual({
      build: [],
      start: [],
    })

    expect(namesOf({ tasks: { dev: 'deno run -A main.ts' } }, 'tasks')).toEqual({ dev: [] })
  })

  it('finds nothing in a manifest without the section, or no manifest at all', () => {
    expect(namesOf({ name: 'app' }, 'scripts')).toEqual({})
    expect(namesOf({ scripts: ['build'] }, 'scripts')).toEqual({})
    expect(namesOf(null, 'tasks')).toEqual({})
  })
})

describe('parseRailsTasks', () => {
  it('reads every prefix Rails has printed, without argument brackets or descriptions', () => {
    expect(
      parseRailsTasks(
        [
          'bin/rails about                     # List versions of all Rails frameworks',
          'bin/rails db:migrate                # Migrate the database (options: VERSION=x)',
          'rails assets:clean[keep]            # Remove old compiled assets',
          'rake log:clear                      # Truncate all/specified *.log files',
          'Run `bin/rails --help` for more',
          '',
        ].join('\n'),
      ),
    ).toEqual({ about: [], 'db:migrate': [], 'assets:clean': [], 'log:clear': [] })
  })
})

describe('rustBinaries', () => {
  it('finds the main binary, src/bin files and directories, and named [[bin]] targets', async () => {
    const root = checkout({
      'Cargo.toml':
        '[package]\nname = "my-app"\n\n[[bin]]\nname = "worker"\npath = "jobs/worker.rs"\n',
      'src/main.rs': 'fn main() {}',
      'src/bin/migrate.rs': 'fn main() {}',
      'src/bin/seed/main.rs': 'fn main() {}',
      'src/bin/notes.txt': '',
    })

    expect(Object.keys(await rustBinaries(root)).sort()).toEqual([
      'migrate',
      'my-app',
      'seed',
      'worker',
    ])
  })

  it('skips src/bin when autobins is off, and a library has no main binary', async () => {
    const root = checkout({
      'Cargo.toml': '[package]\nname = "my-lib"\nautobins = false\n',
      'src/lib.rs': '',
      'src/bin/migrate.rs': 'fn main() {}',
    })

    expect(await rustBinaries(root)).toEqual({})
  })

  it('finds nothing in a manifest it cannot parse', async () => {
    expect(await rustBinaries(checkout({ 'Cargo.toml': '[package\n' }))).toEqual({})
  })

  it('completes binary names with no prefix in front', () => {
    const local = { prefix: '', commands: { 'my-app': [], migrate: [] } }

    expect(commandSuggestions('m', local)).toEqual(['my-app', 'migrate'])
  })
})
