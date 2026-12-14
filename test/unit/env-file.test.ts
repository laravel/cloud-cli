import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import {
  customVariables,
  envVariableTarget,
  notOnCloud,
  pointsAtLocalMachine,
} from '../../src/core/env-file.js'
import type { Framework, Project, Runtime } from '../../src/core/project.js'

function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'cloud-env-'))

  for (const [name, contents] of Object.entries(files)) {
    writeFileSync(join(root, name), contents)
  }

  return root
}

const project = (runtime: Runtime, framework: Framework | null = null): Project => ({
  root: '',
  runtime,
  framework,
  packages: new Set(),
  version: null,
})

async function offered(
  files: Record<string, string>,
  detected: Project | null,
): Promise<Record<string, string>> {
  return Object.fromEntries(await customVariables(checkout(files), detected))
}

describe('pointsAtLocalMachine', () => {
  it.each([
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    '::1',
    'host.docker.internal',
    'postgres://app:secret@localhost:5432/app',
    'redis://127.0.0.1:6379',
    'http://[::1]:8000',
    'LOCALHOST',
  ])('catches %s', (value) => {
    expect(pointsAtLocalMachine(value)).toBe(true)
  })

  it.each([
    'mylocalhost.com',
    'localhost.example.com',
    'https://api.example.com',
    '10.127.0.0.12',
    'sk_live_abc::123',
    '',
  ])('leaves %s alone', (value) => {
    expect(pointsAtLocalMachine(value)).toBe(false)
  })
})

describe('customVariables', () => {
  it('subtracts Laravel’s stock keys', async () => {
    const variables = await offered(
      { '.env': 'APP_NAME=Store\nDB_HOST=db.internal\nSTRIPE_KEY=sk_test_1\n' },
      project('php', 'laravel'),
    )

    expect(variables).toEqual({ STRIPE_KEY: 'sk_test_1' })
  })

  it('drops a blank value, whatever the key', async () => {
    const variables = await offered(
      { '.env': 'STRIPE_KEY=\nSTRIPE_SECRET=""\nSENTRY_DSN=https://k@o1.ingest.sentry.io/1\n' },
      project('php', 'laravel'),
    )

    expect(variables).toEqual({ SENTRY_DSN: 'https://k@o1.ingest.sentry.io/1' })
  })

  it('drops a value that points at the local machine, whatever the key', async () => {
    const variables = await offered(
      {
        '.env':
          'DATABASE_URL=postgres://app@localhost/app\nSEARCH_HOST=127.0.0.1\nSENTRY_DSN=https://k@o1.ingest.sentry.io/1\n',
      },
      project('go'),
    )

    expect(variables).toEqual({ SENTRY_DSN: 'https://k@o1.ingest.sentry.io/1' })
  })

  it('reads only .env.local for Symfony, whose .env deploys with the code', async () => {
    const variables = await offered(
      {
        '.env': 'APP_ENV=dev\nFROM_COMMITTED=1\n',
        '.env.local': 'APP_SECRET=local\nSTRIPE_KEY=sk_test_1\n',
      },
      project('php', 'symfony'),
    )

    expect(variables).toEqual({ STRIPE_KEY: 'sk_test_1' })
  })

  it.each([
    ['Next.js', project('node', 'nextjs')],
    ['TanStack Start', project('node', 'tanstack-start')],
    ['Bun', project('bun', 'hono')],
  ])('lets .env.local override .env for %s', async (_, detected) => {
    const variables = await offered(
      {
        '.env': 'API_URL=https://staging.example.com\nSHARED=1\n',
        '.env.local': 'API_URL=https://example.com\n',
      },
      detected,
    )

    expect(variables).toEqual({ API_URL: 'https://example.com', SHARED: '1' })
  })

  it('ignores .env.local where the framework does not load it', async () => {
    const variables = await offered(
      { '.env': 'A=1\n', '.env.local': 'B=2\n' },
      project('node', 'express'),
    )

    expect(variables).toEqual({ A: '1' })
  })

  it('subtracts NODE_ENV and PORT on every JavaScript runtime', async () => {
    for (const runtime of ['node', 'bun', 'deno'] as const) {
      const variables = await offered(
        { '.env': 'NODE_ENV=development\nPORT=3000\nOPENAI_KEY=sk-1\n' },
        project(runtime),
      )

      expect(variables).toEqual({ OPENAI_KEY: 'sk-1' })
    }
  })

  it('keeps Django’s secret key and drops its debug settings', async () => {
    const variables = await offered(
      { '.env': 'SECRET_KEY=abc\nDEBUG=True\nALLOWED_HOSTS=*\n' },
      project('python', 'django'),
    )

    expect(variables).toEqual({ SECRET_KEY: 'abc' })
  })

  it('never reads .flaskenv and drops Flask’s run settings', async () => {
    const variables = await offered(
      {
        '.flaskenv': 'FLASK_APP=app.py\nFROM_FLASKENV=1\n',
        '.env': 'FLASK_DEBUG=1\nMAIL_API_KEY=key\n',
      },
      project('python', 'flask'),
    )

    expect(variables).toEqual({ MAIL_API_KEY: 'key' })
  })

  it('drops Cloud’s Rails defaults and keeps the secrets a migrating app needs', async () => {
    const variables = await offered(
      {
        '.env':
          'RAILS_ENV=development\nRACK_ENV=development\nRAILS_LOG_TO_STDOUT=1\nPORT=3000\nSECRET_KEY_BASE=abc\nRAILS_MASTER_KEY=def\n',
      },
      project('ruby', 'rails'),
    )

    expect(variables).toEqual({ SECRET_KEY_BASE: 'abc', RAILS_MASTER_KEY: 'def' })
  })

  it.each([
    ['go', 'laravel-go'],
    ['rust', 'laravel-rust'],
  ] as const)('subtracts the %s starter kit’s stock keys', async (runtime, framework) => {
    const stock = readFileSync(
      join(import.meta.dirname, `fixtures/${framework}.env.example`),
      'utf8',
    )
    const env = {
      '.env': `${stock}\nPORT=8000\nSTRIPE_KEY=sk_test_1\nSLACK_BOT_TOKEN=xoxb-1\nTELNYX_KEY=KEY1\nSMS_FROM=+15550100\nRESEND_API_KEY=re_1\n`,
    }

    expect(await offered(env, project(runtime, framework))).toEqual({
      STRIPE_KEY: 'sk_test_1',
      SLACK_BOT_TOKEN: 'xoxb-1',
      TELNYX_KEY: 'KEY1',
      SMS_FROM: '+15550100',
    })
  })

  it('drops the port on Rust, and Rocket’s own address and port', async () => {
    const env = { '.env': 'PORT=8000\nROCKET_PORT=8000\nROCKET_ADDRESS=::\nAPI_KEY=k\n' }

    expect(await offered(env, project('rust'))).toEqual({
      ROCKET_PORT: '8000',
      ROCKET_ADDRESS: '::',
      API_KEY: 'k',
    })
    expect(await offered(env, project('rust', 'rocket'))).toEqual({ API_KEY: 'k' })
  })

  it('still reads .env when it cannot tell what the project is', async () => {
    const variables = await offered({ '.env': 'APP_NAME=Store\nA=1\n' }, null)

    expect(variables).toEqual({ APP_NAME: 'Store', A: '1' })
  })

  it('offers nothing when there is no file to read', async () => {
    expect(await offered({}, project('php', 'laravel'))).toEqual({})
  })
})

describe('notOnCloud', () => {
  it('keeps what Cloud lacks or holds differently, and drops what matches', () => {
    const local = new Map([
      ['NEW_KEY', 'new'],
      ['SAME_KEY', 'same'],
      ['CHANGED_KEY', 'local'],
    ])

    expect(
      notOnCloud(local, [
        { key: 'SAME_KEY', value: 'same' },
        { key: 'CHANGED_KEY', value: 'remote' },
        { key: 'CLOUD_ONLY', value: 'x' },
      ]),
    ).toEqual(['NEW_KEY', 'CHANGED_KEY'])
  })
})

describe('envVariableTarget', () => {
  const KEY = 'LARAVEL_CLOUD_MODEL_GATEWAY_API_KEY'

  it('is null when the project has none of its env files', async () => {
    expect(await envVariableTarget(checkout({}), null, KEY)).toBeNull()
    expect(
      await envVariableTarget(checkout({ '.env': 'A=1\n' }), project('php', 'symfony'), KEY),
    ).toBeNull()
  })

  it('says whether the file it would write already sets the key', async () => {
    expect(await envVariableTarget(checkout({ '.env': 'A=1\n' }), null, KEY)).toEqual({
      file: '.env',
      isSet: false,
    })
    expect(
      await envVariableTarget(checkout({ '.env': `A=1\nexport ${KEY}=lcai_old\n` }), null, KEY),
    ).toEqual({ file: '.env', isSet: true })
  })

  it('treats a blank value as unset', async () => {
    for (const line of [`${KEY}=`, `${KEY}=""`, `export ${KEY}=''`, `${KEY} = `]) {
      expect(await envVariableTarget(checkout({ '.env': `A=1\n${line}\n` }), null, KEY)).toEqual({
        file: '.env',
        isSet: false,
      })
    }
  })

  it('targets .env.local where it wins, even when only .env exists or sets the key', async () => {
    expect(
      await envVariableTarget(
        checkout({ '.env': `${KEY}=lcai_old\n` }),
        project('node', 'nextjs'),
        KEY,
      ),
    ).toEqual({ file: '.env.local', isSet: false })
  })
})
