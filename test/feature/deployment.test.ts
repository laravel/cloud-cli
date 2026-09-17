import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
  rel,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const DEPLOYMENT = res(
  'deployments',
  'depl-1',
  {
    status: 'finished',
    commit_hash: 'abc1234',
    commit_message: 'Ship it',
    commit_author: 'joe',
    started_at: '2026-01-02T03:04:05.000000Z',
    finished_at: '2026-01-02T03:07:05.000000Z',
    branch_name: 'main',
    php_major_version: '8.4',
    uses_octane: false,
    uses_hibernation: false,
  },
  { environment: rel('environments', 'env-1'), initiator: rel('users', 'user-1') },
)

const COMMAND = res(
  'codeExecutions',
  'comm-1',
  {
    // The wire calls it `command`; the `--json` contract advertises `code`.
    command: 'php artisan migrate',
    status: 'finished',
    output: 'Nothing to migrate.',
    exit_code: 0,
    failure_reason: null,
    started_at: '2026-01-02T03:04:05.000000Z',
    finished_at: '2026-01-02T03:04:09.000000Z',
    created_at: '2026-01-02T03:04:00.000000Z',
  },
  { environment: rel('environments', 'env-1') },
)

const READ = {
  'GET /applications': many([application()], [organization()]),
  'GET /applications/{application}': one(application(), [organization()]),
  'GET /applications/{application}/environments': many([environment()], [application()]),
  'GET /environments/{environment}': one(environment(), [application()]),
  'GET /environments/{environment}/deployments': many([DEPLOYMENT], [environment()]),
  'GET /deployments/{deployment}': one(DEPLOYMENT, [environment()]),
  'GET /environments/{environment}/commands': many([COMMAND], [environment()]),
  'GET /commands/{command}': one(COMMAND, [environment()]),
}

describe('deployment:get', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['deployment:get', 'depl-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'depl-1',
      status: 'finished',
      commitHash: 'abc1234',
      commitMessage: 'Ship it',
      branchName: 'main',
      initiatorId: 'user-1',
      environment: { id: 'env-1', name: 'production' },
    })
  })
})

describe('command:get', () => {
  it('emits the command under `code`, the key the contract advertises', async () => {
    // The API sends the snippet as `command` and `code` is the key the contract advertises, so
    // this maps one onto the other rather than publishing an empty string — and carries
    // `failureReason` beside it.
    const run = await runCloud(['command:get', 'comm-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'comm-1',
      code: 'php artisan migrate',
      status: 'finished',
      exitCode: 0,
      failureReason: null,
      environmentId: 'env-1',
    })
  })
})

describe('command:list', () => {
  it('lists an environment’s commands', async () => {
    const run = await runCloud(['command:list', 'env-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'comm-1', code: 'php artisan migrate' }])
  })
})

describe('deployment:list', () => {
  it('lists an environment’s deployments', async () => {
    const run = await runCloud(['deployment:list', 'env-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'depl-1', status: 'finished' }])
  })
})
