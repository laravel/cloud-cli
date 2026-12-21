import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
  rel,
  rels,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

/**
 * Shapes from the live spec's `WebhookEndpointResource` and `WebhookDeliveryResource`. The id
 * prefix is undocumented, so these ids carry none.
 */

const ENDPOINT_ID = '9f2c4d1a'

const ENDPOINT = res('webhook_endpoints', ENDPOINT_ID, {
  url: 'https://example.com/hooks/cloud',
  events: ['deployment.live', 'deployment.failed'],
  enabled: true,
  last_delivery_at: '2026-11-29T10:15:00.000000Z',
  last_outcome: 'succeeded',
  created_at: '2026-11-01T09:00:00.000000Z',
})

/** What the create and a rotation send: the one time the secret is on the resource. */
const WITH_SECRET = res('webhook_endpoints', ENDPOINT_ID, {
  url: 'https://example.com/hooks/cloud',
  secret: 'whsec_9c1f0e7a2b5d4c3e8f6a1b0d',
  events: ['deployment.live', 'deployment.failed'],
  enabled: true,
  last_delivery_at: null,
  last_outcome: null,
  created_at: '2026-11-30T12:00:00.000000Z',
})

const delivery = (id: string, attributes: Record<string, unknown> = {}) =>
  res('webhook_deliveries', id, {
    event_id: 'evt-3f1c2b9a',
    event: 'deployment.live',
    attempt: 1,
    outcome: 'succeeded',
    request: {
      url: 'https://example.com/hooks/cloud',
      headers: {
        'Content-Type': 'application/json',
        'X-Cloud-Event': 'deployment.live',
        'X-Cloud-Event-Id': 'evt-3f1c2b9a',
        'X-Cloud-Delivery': id,
        'X-Cloud-Timestamp': '1764411300',
        'X-Cloud-Signature':
          'sha256=4b1f0c2d9e8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c',
      },
      body: '{"event":"deployment.live"}',
    },
    response: { status_code: 200, headers: { 'Content-Type': 'text/plain' }, body: 'ok' },
    error: null,
    duration_ms: 142,
    created_at: '2026-11-29T10:15:00.000000Z',
    ...attributes,
  })

// A lookup by URL resolves the environment with no argument, and that reads the application's
// `environments` relationship and the side-loaded environments, as the API sends them.
const APPLICATION = res('applications', 'app-1', application().attributes, {
  organization: rel('organizations', 'org-1'),
  environments: rels('environments', ['env-1']),
})

const READ = {
  ...ORGANIZATION,
  'GET /applications': many([APPLICATION], [organization(), environment()]),
  'GET /applications/{application}': one(APPLICATION, [organization(), environment()]),
  'GET /applications/{application}/environments': many([environment()], [APPLICATION]),
  'GET /environments/{environment}': one(environment(), [APPLICATION]),
  'GET /environments/{environment}/webhook-endpoints': many([ENDPOINT]),
  'GET /webhook-endpoints/{webhookEndpoint}': one(ENDPOINT),
}

describe('webhook-endpoint:list and :get', () => {
  it('lists an environment’s endpoints', async () => {
    const run = await runCloud(['webhook-endpoint:list', 'env-1'], READ)

    succeeded(run)
    expect(run.to('GET /environments/{environment}/webhook-endpoints')[0]?.path).toBe(
      '/environments/env-1/webhook-endpoints',
    )
    expect(run.payload).toEqual([
      {
        id: ENDPOINT_ID,
        url: 'https://example.com/hooks/cloud',
        events: ['deployment.live', 'deployment.failed'],
        enabled: true,
        lastDeliveryAt: '2026-11-29T10:15:00.000000Z',
        lastOutcome: 'succeeded',
        createdAt: '2026-11-01T09:00:00.000000Z',
        secret: null,
      },
    ])
  })

  it('fetches an id without asking which environment it is in', async () => {
    const run = await runCloud(['webhook-endpoint:get', ENDPOINT_ID], READ)

    succeeded(run)
    expect(run.to('GET /webhook-endpoints/{webhookEndpoint}')[0]?.path).toBe(
      `/webhook-endpoints/${ENDPOINT_ID}`,
    )
    expect(run.to('GET /environments/{environment}/webhook-endpoints')).toHaveLength(0)
    expect(run.payload).toMatchObject({ id: ENDPOINT_ID, url: 'https://example.com/hooks/cloud' })
  })

  it('finds an endpoint by its URL in the environment, never fetching the URL as an id', async () => {
    const run = await runCloud(['webhook-endpoint:get', 'https://example.com/hooks/cloud'], READ)

    succeeded(run)
    expect(run.to('GET /webhook-endpoints/{webhookEndpoint}')).toHaveLength(0)
    expect(run.payload).toMatchObject({ id: ENDPOINT_ID })
  })

  it('falls back to the URLs when an id is not found', async () => {
    const other = res('webhook_endpoints', '5e8a7b3c', {
      ...ENDPOINT.attributes,
      url: 'https://example.com/hooks/other',
    })
    const run = await runCloud(['webhook-endpoint:get', 'missing'], {
      ...READ,
      'GET /environments/{environment}/webhook-endpoints': many([ENDPOINT, other]),
      'GET /webhook-endpoints/{webhookEndpoint}': { status: 404, body: { message: 'Not found' } },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('resource_not_found')
    expect(run.to('GET /environments/{environment}/webhook-endpoints')).toHaveLength(1)
  })
})

describe('webhook-endpoint:create', () => {
  const routes = {
    ...READ,
    'POST /environments/{environment}/webhook-endpoints': { status: 201, body: one(WITH_SECRET) },
  }

  it('sends the URL and events, and leaves enabled to the API', async () => {
    const run = await runCloud(
      [
        'webhook-endpoint:create',
        'env-1',
        '--url=https://example.com/hooks/cloud',
        '--event=deployment.live',
        '--event=deployment.failed',
      ],
      routes,
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/webhook-endpoints')[0]?.body).toEqual({
      url: 'https://example.com/hooks/cloud',
      events: ['deployment.live', 'deployment.failed'],
    })
  })

  it('sends enabled: false only for --disabled', async () => {
    const run = await runCloud(
      [
        'webhook-endpoint:create',
        'env-1',
        '--url=https://example.com/hooks/cloud',
        '--event=deployment.post_deploy_failed',
        '--disabled',
      ],
      routes,
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/webhook-endpoints')[0]?.body).toEqual({
      url: 'https://example.com/hooks/cloud',
      events: ['deployment.post_deploy_failed'],
      enabled: false,
    })
  })

  it('masks the one-time secret, and says so, unless --show-sensitive', async () => {
    const args = [
      'webhook-endpoint:create',
      'env-1',
      '--url=https://example.com/hooks/cloud',
      '--event=deployment.live',
    ]
    const masked = await runCloud(args, routes)
    const shown = await runCloud([...args, '--show-sensitive'], routes)

    succeeded(masked)
    succeeded(shown)
    expect(masked.payload).toMatchObject({ secret: expect.not.stringContaining('whsec_') })
    expect(masked.stderr).toContain('--show-sensitive')
    expect(shown.payload).toMatchObject({ secret: 'whsec_9c1f0e7a2b5d4c3e8f6a1b0d' })
    expect(shown.stderr).not.toContain('"warning":true')
  })

  it('requires an event headlessly', async () => {
    const run = await runCloud(
      ['webhook-endpoint:create', 'env-1', '--url=https://example.com/hooks/cloud'],
      routes,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /environments/{environment}/webhook-endpoints')).toHaveLength(0)
  })

  it('refuses an unknown event before sending anything', async () => {
    const run = await runCloud(
      [
        'webhook-endpoint:create',
        'env-1',
        '--url=https://example.com/hooks/cloud',
        '--event=deployment.started',
      ],
      routes,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('deployment.started')
    expect(run.to('POST /environments/{environment}/webhook-endpoints')).toHaveLength(0)
  })
})

describe('webhook-endpoint:update', () => {
  const routes = {
    ...READ,
    'PATCH /webhook-endpoints/{webhookEndpoint}': one(ENDPOINT),
  }

  it('sends only what the flags named', async () => {
    const run = await runCloud(
      ['webhook-endpoint:update', ENDPOINT_ID, '--enabled=false', '--force'],
      routes,
    )

    succeeded(run)
    expect(run.to('PATCH /webhook-endpoints/{webhookEndpoint}')[0]?.body).toEqual({
      enabled: false,
    })
  })

  it('replaces the events and the URL', async () => {
    const run = await runCloud(
      [
        'webhook-endpoint:update',
        ENDPOINT_ID,
        '--url=https://example.com/hooks/v2',
        '--event=deployment.succeeded',
        '--force',
      ],
      routes,
    )

    succeeded(run)
    expect(run.to('PATCH /webhook-endpoints/{webhookEndpoint}')[0]?.body).toEqual({
      url: 'https://example.com/hooks/v2',
      events: ['deployment.succeeded'],
    })
  })

  it('needs a flag headlessly', async () => {
    const run = await runCloud(['webhook-endpoint:update', ENDPOINT_ID], routes)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('PATCH /webhook-endpoints/{webhookEndpoint}')).toHaveLength(0)
  })
})

describe('webhook-endpoint:delete', () => {
  const routes = { ...READ, 'DELETE /webhook-endpoints/{webhookEndpoint}': { status: 204 } }

  it('deletes once --force is given', async () => {
    const run = await runCloud(['webhook-endpoint:delete', ENDPOINT_ID, '--force'], routes)

    succeeded(run)
    expect(run.to('DELETE /webhook-endpoints/{webhookEndpoint}')[0]?.path).toBe(
      `/webhook-endpoints/${ENDPOINT_ID}`,
    )
  })

  it('refuses without --force headlessly', async () => {
    const run = await runCloud(['webhook-endpoint:delete', ENDPOINT_ID], routes)

    expect(run.exitCode).not.toBe(0)
    expect(run.to('DELETE /webhook-endpoints/{webhookEndpoint}')).toHaveLength(0)
  })
})

describe('webhook-endpoint:test', () => {
  it('emits the ping and exits 0 when it was answered', async () => {
    const run = await runCloud(['webhook-endpoint:test', ENDPOINT_ID], {
      ...READ,
      'POST /webhook-endpoints/{webhookEndpoint}/test': {
        status: 201,
        body: one(delivery('d-1', { event: 'ping' })),
      },
    })

    succeeded(run)
    expect(run.to('POST /webhook-endpoints/{webhookEndpoint}/test')).toHaveLength(1)
    expect(run.payload).toMatchObject({
      id: 'd-1',
      event: 'ping',
      outcome: 'succeeded',
      response: { statusCode: 200, body: 'ok' },
      durationMs: 142,
    })
  })

  it('exits 1 with the delivery when the URL was blocked', async () => {
    const run = await runCloud(['webhook-endpoint:test', ENDPOINT_ID], {
      ...READ,
      'POST /webhook-endpoints/{webhookEndpoint}/test': {
        status: 201,
        body: one(
          delivery('d-2', {
            event: 'ping',
            outcome: 'blocked',
            response: null,
            error: 'The URL resolves to a private address.',
            duration_ms: null,
          }),
        ),
      },
    })

    expect(run.exitCode).toBe(1)
    expect(run.payload).toMatchObject({
      outcome: 'blocked',
      response: null,
      error: 'The URL resolves to a private address.',
    })
  })

  it('exits 1 when the ping failed', async () => {
    const run = await runCloud(['webhook-endpoint:test', ENDPOINT_ID], {
      ...READ,
      'POST /webhook-endpoints/{webhookEndpoint}/test': {
        status: 201,
        body: one(
          delivery('d-3', {
            event: 'ping',
            outcome: 'failed',
            error: 'Connection timed out.',
            response: null,
          }),
        ),
      },
    })

    expect(run.exitCode).toBe(1)
    expect(run.payload).toMatchObject({ outcome: 'failed' })
  })
})

describe('webhook-endpoint:deliveries', () => {
  it('lists the deliveries with their requests and responses', async () => {
    const run = await runCloud(['webhook-endpoint:deliveries', ENDPOINT_ID], {
      ...READ,
      'GET /webhook-endpoints/{webhookEndpoint}/deliveries': many([
        delivery('d-2', { attempt: 2 }),
        delivery('d-1', {
          outcome: 'failed',
          response: { status_code: 500, headers: {}, body: null },
        }),
      ]),
    })

    succeeded(run)
    expect(run.to('GET /webhook-endpoints/{webhookEndpoint}/deliveries')[0]?.path).toBe(
      `/webhook-endpoints/${ENDPOINT_ID}/deliveries`,
    )
    expect(run.payload).toEqual([
      expect.objectContaining({
        id: 'd-2',
        eventId: 'evt-3f1c2b9a',
        attempt: 2,
        request: expect.objectContaining({
          url: 'https://example.com/hooks/cloud',
          body: '{"event":"deployment.live"}',
        }),
        response: { statusCode: 200, headers: { 'Content-Type': 'text/plain' }, body: 'ok' },
      }),
      expect.objectContaining({
        id: 'd-1',
        outcome: 'failed',
        response: { statusCode: 500, headers: {}, body: null },
      }),
    ])
  })
})

describe('webhook-endpoint:rotate-secret', () => {
  const routes = {
    ...READ,
    'POST /webhook-endpoints/{webhookEndpoint}/secret': one(WITH_SECRET),
  }

  it('refuses without --force headlessly, since the old secret stops working', async () => {
    const run = await runCloud(['webhook-endpoint:rotate-secret', ENDPOINT_ID], routes)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.code).toBe('force_required')
    expect(run.to('POST /webhook-endpoints/{webhookEndpoint}/secret')).toHaveLength(0)
  })

  it('masks the new secret unless --show-sensitive', async () => {
    const masked = await runCloud(
      ['webhook-endpoint:rotate-secret', ENDPOINT_ID, '--force'],
      routes,
    )
    const shown = await runCloud(
      ['webhook-endpoint:rotate-secret', ENDPOINT_ID, '--force', '--show-sensitive'],
      routes,
    )

    succeeded(masked)
    succeeded(shown)
    expect(masked.to('POST /webhook-endpoints/{webhookEndpoint}/secret')).toHaveLength(1)
    expect(masked.payload).toMatchObject({ secret: expect.not.stringContaining('whsec_') })
    expect(masked.stderr).toContain('--show-sensitive')
    expect(shown.payload).toMatchObject({ secret: 'whsec_9c1f0e7a2b5d4c3e8f6a1b0d' })
    // Nothing was masked, so there is nothing to warn about.
    expect(shown.stderr).not.toContain('"warning":true')
  })
})
