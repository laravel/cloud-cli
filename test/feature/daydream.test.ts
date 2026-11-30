import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  ORGANIZATION,
  organization,
  rel,
  rels,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'
import type { RecordedRequest } from '../helpers/stub-api.js'

/**
 * The screensaver's sky is a reading of the organization, so a JSON run answers with it. Each
 * cloud's weather comes from its environment's status and its newest deployment.
 */

const APPLICATION = res('applications', 'app-1', application().attributes, {
  organization: rel('organizations', 'org-1'),
  environments: rels('environments', ['env-1', 'env-2', 'env-3', 'env-4', 'env-5']),
  defaultEnvironment: rel('environments', 'env-1'),
})

const ENVIRONMENTS = [
  environment(),
  res('environments', 'env-2', {
    ...environment().attributes,
    name: 'staging',
    status: 'hibernating',
  }),
  res('environments', 'env-3', {
    ...environment().attributes,
    name: 'preview',
    status: 'deploying',
  }),
  res('environments', 'env-4', {
    ...environment().attributes,
    name: 'demo',
    uses_hibernation: true,
  }),
  res('environments', 'env-5', {
    ...environment().attributes,
    name: 'sandbox',
    uses_hibernation: true,
  }),
]

const deployment = (status: string) => res('deployments', 'depl-1', { status, branch_name: 'main' })

/**
 * A recording's shape: the app scaled to zero at 14:34, so `demo` is asleep while `sandbox`, the
 * same apart from one replica still up, is awake. Both report `running`.
 */
const metrics = (request: RecordedRequest) => ({
  data: {
    replica_count: {
      labels: ['App'],
      average: [0],
      data: [
        { x: '2026-11-30T14:28:55.000000Z', y: [1] },
        { x: '2026-11-30T14:34:19.000000Z', y: [request.path.includes('env-4') ? 0 : 1] },
      ],
    },
  },
})

/** Production's last deploy failed; the others have none. */
const deployments = (request: RecordedRequest) =>
  many(request.path.includes('env-1') ? [deployment('deployment.failed')] : [])

describe('daydream', () => {
  it('emits the forecast, production first', async () => {
    const run = await runCloud(['daydream'], {
      ...ORGANIZATION,
      'GET /applications': many([APPLICATION], [organization(), ...ENVIRONMENTS]),
      'GET /environments/{environment}/deployments': deployments,
      'GET /environments/{environment}/metrics': metrics,
    })

    succeeded(run)
    expect(run.payload).toEqual([
      expect.objectContaining({ environmentId: 'env-1', application: 'Store', weather: 'storm' }),
      expect.objectContaining({ environmentId: 'env-4', environment: 'demo', weather: 'asleep' }),
      expect.objectContaining({
        environmentId: 'env-3',
        environment: 'preview',
        weather: 'drizzle',
      }),
      expect.objectContaining({ environmentId: 'env-5', environment: 'sandbox', weather: 'clear' }),
      expect.objectContaining({
        environmentId: 'env-2',
        environment: 'staging',
        weather: 'asleep',
      }),
    ])
    expect(run.to('GET /environments/{environment}/deployments')).toHaveLength(5)
    // Only environments that can scale to zero are asked how many replicas they run.
    expect(
      run.to('GET /environments/{environment}/metrics').map((request) => request.path),
    ).toEqual(['/environments/env-4/metrics', '/environments/env-5/metrics'])
  })
})
