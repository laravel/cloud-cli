import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  DEPLOYMENT_LOGS,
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
    slug: 'brave-otter',
    hibernation_wake_up_interval: 30,
    trigger: null,
    trigger_reference: null,
  },
  { environment: rel('environments', 'env-1'), initiator: rel('users', 'user-1') },
)

const INITIATOR = res('users', 'user-1', {
  name: 'Taylor',
  email: 'taylor@example.com',
  avatar_url: 'https://example.com/taylor.png',
  created_at: '2026-01-01T00:00:00.000000Z',
})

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
  'GET /deployments/{deployment}': one(DEPLOYMENT, [environment(), INITIATOR]),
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
      initiator: {
        id: 'user-1',
        name: 'Taylor',
        email: 'taylor@example.com',
        avatarUrl: 'https://example.com/taylor.png',
        createdAt: '2026-01-01T00:00:00.000000Z',
      },
      slug: 'brave-otter',
      hibernationWakeUpInterval: 30,
      trigger: null,
      triggerReference: null,
      environment: { id: 'env-1', name: 'production' },
    })
    expect(run.to('GET /deployments/{deployment}')[0]?.query.get('include')).toBe(
      'environment,initiator',
    )
  })

  it('says why Cloud started a deployment itself', async () => {
    const patch = res(
      'deployments',
      'depl-1',
      {
        ...DEPLOYMENT.attributes,
        trigger: 'patch',
        trigger_reference: 'CVE-2026-12345',
      },
      { environment: rel('environments', 'env-1'), initiator: { data: null } },
    )

    const run = await runCloud(['deployment:get', 'depl-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /deployments/{deployment}': one(patch, [environment()]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'depl-1',
      trigger: 'patch',
      triggerReference: 'CVE-2026-12345',
      initiator: null,
    })
  })
})

describe('deployment:logs', () => {
  it('emits both phases, with the absent step fields as null', async () => {
    const run = await runCloud(['deployment:logs', 'depl-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /deployments/{deployment}/logs': DEPLOYMENT_LOGS,
    })

    succeeded(run)
    expect(run.payload).toEqual({
      deploymentId: 'depl-1',
      deploymentStatus: 'build.failed',
      build: {
        available: true,
        steps: [
          {
            step: 'git.clone',
            status: 'finished',
            description: 'Cloning application source control repository',
            output: null,
            durationMs: 4210,
            time: '00:00:04',
          },
          {
            step: 'php.command',
            status: 'failed',
            description: 'Running build commands',
            output: 'npm ERR! missing script: build',
            durationMs: 12000,
            time: '00:00:16',
          },
          {
            step: 'image.upload',
            status: 'cancelled',
            description: 'Uploading application',
            output: null,
            durationMs: null,
            time: null,
          },
        ],
      },
      deploy: { available: false, steps: [] },
    })
  })

  it('narrows with --fields', async () => {
    const run = await runCloud(['deployment:logs', 'depl-1', '--fields=deploymentStatus'], {
      ...ORGANIZATION,
      ...READ,
      'GET /deployments/{deployment}/logs': DEPLOYMENT_LOGS,
    })

    succeeded(run)
    expect(run.payload).toEqual({ deploymentStatus: 'build.failed' })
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

describe('command:get with output too long to send', () => {
  it('says the output is cut and where the whole of it is', async () => {
    const truncated = res(
      'commands',
      'comm-1',
      {
        ...COMMAND.attributes,
        output: '…the last lines',
        output_truncated: true,
        output_url: 'https://storage.example.com/comm-1.json?signature=abc',
      },
      { environment: rel('environments', 'env-1') },
    )

    const run = await runCloud(['command:get', 'comm-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /commands/{command}': one(truncated, [environment()]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      output: '…the last lines',
      outputTruncated: true,
      outputUrl: 'https://storage.example.com/comm-1.json?signature=abc',
    })
  })

  it('says the output is whole when it is', async () => {
    const run = await runCloud(['command:get', 'comm-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({ outputTruncated: false, outputUrl: null })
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
