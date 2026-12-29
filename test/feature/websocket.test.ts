import { describe, expect, it } from 'vite-plus/test'
import {
  many,
  one,
  ORGANIZATION,
  REGIONS,
  rel,
  rels,
  res,
  WEBSOCKET_TYPES,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const CLUSTER = res(
  'websocketServers',
  'ws-1',
  {
    name: 'realtime',
    type: 'reverb',
    region: 'us-east-2',
    status: 'running',
    max_connections: 500,
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { applications: rels('websocketApplications', ['wsa-1']) },
)

const APPLICATION = res(
  'websocketApplications',
  'wsa-1',
  {
    name: 'chat',
    app_id: 'app-id-1',
    allowed_origins: ['*'],
    ping_interval: 30,
    activity_timeout: 60,
    max_message_size: 10_000,
    max_connections: 100,
    key: 'public-client-key',
    secret: 'private-server-secret',
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { server: rel('websocketServers', 'ws-1') },
)

const READ = {
  'GET /websocket-servers': many([CLUSTER]),
  'GET /websocket-servers/{websocketServer}': one(CLUSTER),
  'GET /websocket-servers/{websocketServer}/applications': many([APPLICATION], [CLUSTER]),
  'GET /websocket-applications/{websocketApplication}': one(APPLICATION, [CLUSTER]),
}

const CREATE = {
  ...ORGANIZATION,
  ...REGIONS,
  ...READ,
  ...WEBSOCKET_TYPES,
  'POST /websocket-servers': one(CLUSTER),
}

describe('websocket-cluster:create', () => {
  it('sends the type the API requires and nothing prompts for', async () => {
    // The body omitted `type` and 422'd on every run; nothing but a look at the request found it.
    const run = await runCloud(
      [
        'websocket-cluster:create',
        '--name=realtime',
        '--region=us-east-2',
        '--max-connections=500',
      ],
      CREATE,
    )

    succeeded(run)
    expect(run.to('POST /websocket-servers')[0]?.body).toEqual({
      name: 'realtime',
      region: 'us-east-2',
      type: 'reverb',
      max_connections: 500,
    })
  })

  it('takes the smallest tier the plan offers when none is named', async () => {
    const run = await runCloud(
      ['websocket-cluster:create', '--name=realtime', '--region=us-east-2'],
      CREATE,
    )

    succeeded(run)
    expect(run.to('POST /websocket-servers')[0]?.body).toMatchObject({ max_connections: 100 })
  })

  it('refuses a tier the plan does not include, before creating anything', async () => {
    const run = await runCloud(
      [
        'websocket-cluster:create',
        '--name=realtime',
        '--region=us-east-2',
        '--max-connections=10000',
      ],
      CREATE,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('10000')
    expect(run.to('POST /websocket-servers')).toHaveLength(0)
  })

  it('refuses a region the type does not run in', async () => {
    const run = await runCloud(
      ['websocket-cluster:create', '--name=realtime', '--region=me-central-1'],
      CREATE,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /websocket-servers')).toHaveLength(0)
  })
})

describe('websocket-cluster:types', () => {
  it('emits every type with its tiers, the ones off the plan included', async () => {
    const run = await runCloud(['websocket-cluster:types'], { ...ORGANIZATION, ...WEBSOCKET_TYPES })

    succeeded(run)
    expect(run.payload).toMatchObject([
      {
        type: 'reverb',
        available: true,
        maxConnections: expect.arrayContaining([
          { value: 10000, label: '10,000', available: false },
        ]),
      },
    ])
  })
})

describe('websocket-application:get', () => {
  it('masks the secret and leaves the key alone', async () => {
    // `key` is the public client key that belongs in front-end config. Masking it breaks
    // `websocket-application:get --json | jq .key`.
    const run = await runCloud(['websocket-application:get', 'wsa-1'], {
      ...ORGANIZATION,
      ...READ,
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      key: 'public-client-key',
      secret: '*****',
      serverId: 'ws-1',
    })
  })

  it('carries the nested server', async () => {
    const run = await runCloud(['websocket-application:get', 'wsa-1'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.payload).toMatchObject({ server: { id: 'ws-1', name: 'realtime' } })
  })

  it('reports withheld credentials as null, not as a masked secret', async () => {
    // Cloud leaves the key and secret out for a token that may not view credentials.
    const { key: _key, secret: _secret, ...rest } = APPLICATION.attributes ?? {}
    const hidden = { ...APPLICATION, attributes: rest }

    const run = await runCloud(['websocket-application:get', 'wsa-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /websocket-applications/{websocketApplication}': one(hidden, [CLUSTER]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ key: null, secret: null })
  })
})

describe('websocket-application:create', () => {
  it('sends the body the API takes', async () => {
    const run = await runCloud(
      [
        'websocket-application:create',
        'ws-1',
        '--name=chat',
        '--ping-interval=30',
        '--activity-timeout=60',
        '--allowed-origins=*',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /websocket-servers/{websocketServer}/applications': one(APPLICATION, [CLUSTER]),
      },
    )

    succeeded(run)
    expect(run.to('POST /websocket-servers/{websocketServer}/applications')[0]?.body).toMatchObject(
      {
        name: 'chat',
        ping_interval: 30,
        activity_timeout: 60,
      },
    )
  })

  it('splits comma-separated origins, and needs only a name when nobody is there', async () => {
    const run = await runCloud(
      [
        'websocket-application:create',
        'ws-1',
        '--name=chat',
        '--allowed-origins=https://a.test, https://b.test',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /websocket-servers/{websocketServer}/applications': one(APPLICATION, [CLUSTER]),
      },
    )

    succeeded(run)
    expect(run.to('POST /websocket-servers/{websocketServer}/applications')[0]?.body).toEqual({
      name: 'chat',
      ping_interval: 60,
      activity_timeout: 30,
      allowed_origins: ['https://a.test', 'https://b.test'],
    })
  })
})

describe('websocket-application:update', () => {
  it('sends what it asked for, not only the name', async () => {
    // A prompt whose answer never reaches the body is worse than no prompt: it reports a change
    // that did not happen.
    const run = await runCloud(
      ['websocket-application:update', 'wsa-1', '--name=rooms', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /websocket-applications/{websocketApplication}': one(APPLICATION, [CLUSTER]),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /websocket-applications/{websocketApplication}')[0]?.body).toEqual({
      name: 'rooms',
    })
  })

  it('sends only the settings the flags named, as the types the API takes', async () => {
    const run = await runCloud(
      [
        'websocket-application:update',
        'wsa-1',
        '--allowed-origins=https://a.test, https://b.test',
        '--ping-interval=20',
        '--activity-timeout=45',
        '--force',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /websocket-applications/{websocketApplication}': one(APPLICATION, [CLUSTER]),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /websocket-applications/{websocketApplication}')[0]?.body).toEqual({
      allowed_origins: ['https://a.test', 'https://b.test'],
      ping_interval: 20,
      activity_timeout: 45,
    })
  })

  it('clears the allowed origins with an empty value', async () => {
    const run = await runCloud(
      ['websocket-application:update', 'wsa-1', '--allowed-origins=', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /websocket-applications/{websocketApplication}': one(APPLICATION, [CLUSTER]),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /websocket-applications/{websocketApplication}')[0]?.body).toEqual({
      allowed_origins: [],
    })
  })
})

describe('websocket-cluster:delete', () => {
  it('deletes once --force is given', async () => {
    const run = await runCloud(['websocket-cluster:delete', 'ws-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /websocket-servers/{websocketServer}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /websocket-servers/{websocketServer}')).toHaveLength(1)
  })
})

describe('websocket-cluster:start', () => {
  it('starts the cluster and emits it re-fetched', async () => {
    const run = await runCloud(['websocket-cluster:start', 'realtime'], {
      ...ORGANIZATION,
      ...READ,
      'POST /websocket-servers/{websocketServer}/start': one(CLUSTER),
    })

    succeeded(run)
    expect(run.to('POST /websocket-servers/{websocketServer}/start')).toHaveLength(1)
    expect(run.to('POST /websocket-servers/{websocketServer}/start')[0]?.path).toContain(
      '/websocket-servers/ws-1/start',
    )
    expect(run.requests.map((request) => request.method).slice(-2)).toEqual(['POST', 'GET'])
    expect(run.payload).toMatchObject({ id: 'ws-1', name: 'realtime' })
  })

  it('reports why the API refused', async () => {
    const run = await runCloud(['websocket-cluster:start', 'ws-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /websocket-servers/{websocketServer}/start': {
        status: 422,
        body: {
          message: 'The WebSocket cluster is already running.',
          errors: { global: ['The WebSocket cluster is already running.'] },
        },
      },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('The WebSocket cluster is already running.')
  })
})

describe('websocket-cluster:stop', () => {
  it('refuses without --force when nobody can confirm', async () => {
    const run = await runCloud(['websocket-cluster:stop', 'ws-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /websocket-servers/{websocketServer}/stop': one(CLUSTER),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to('POST /websocket-servers/{websocketServer}/stop')).toHaveLength(0)
  })

  it('stops the cluster once --force is given and emits it', async () => {
    const run = await runCloud(['websocket-cluster:stop', 'ws-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'POST /websocket-servers/{websocketServer}/stop': one(CLUSTER),
    })

    succeeded(run)
    expect(run.to('POST /websocket-servers/{websocketServer}/stop')).toHaveLength(1)
    expect(run.payload).toMatchObject({ id: 'ws-1', name: 'realtime', type: 'reverb' })
  })
})

describe('websocket-cluster:get, :list and :update', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['websocket-cluster:get', 'ws-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'ws-1',
      name: 'realtime',
      type: 'reverb',
      region: 'us-east-2',
      // A string, which is what this field has always published, and `--json` is contract.
      maxConnections: '500',
      applicationIds: ['wsa-1'],
    })
  })

  it('publishes a custom limit as the API sends it', async () => {
    // The spec types `max_connections` as a string now that a cluster can have a custom limit.
    const custom = res('websocketServers', 'ws-1', {
      ...CLUSTER.attributes,
      max_connections: '750',
      connection_distribution_strategy: 'custom',
    })
    const run = await runCloud(['websocket-cluster:get', 'ws-1'], {
      ...ORGANIZATION,
      'GET /websocket-servers/{websocketServer}': one(custom),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'ws-1', maxConnections: '750' })
  })

  it('lists clusters', async () => {
    const run = await runCloud(['websocket-cluster:list'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'ws-1' }])
  })

  it('updates only what the flags named', async () => {
    const run = await runCloud(['websocket-cluster:update', 'ws-1', '--name=live', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /websocket-servers/{websocketServer}': one(CLUSTER),
    })

    succeeded(run)
    expect(run.to('PATCH /websocket-servers/{websocketServer}')[0]?.body).toEqual({ name: 'live' })
    expect(run.to('GET /websocket-servers/types')).toHaveLength(0)
  })

  it('sends a max connections tier the plan offers', async () => {
    const run = await runCloud(
      ['websocket-cluster:update', 'ws-1', '--max-connections=2000', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        ...WEBSOCKET_TYPES,
        'PATCH /websocket-servers/{websocketServer}': one(CLUSTER),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /websocket-servers/{websocketServer}')[0]?.body).toEqual({
      max_connections: 2000,
    })
  })

  it('refuses a tier off the plan before sending anything', async () => {
    const run = await runCloud(
      ['websocket-cluster:update', 'ws-1', '--max-connections=10000', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        ...WEBSOCKET_TYPES,
        'PATCH /websocket-servers/{websocketServer}': one(CLUSTER),
      },
    )

    expect(run.error?.message).toContain('Your plan does not include 10000')
    expect(run.to('PATCH /websocket-servers/{websocketServer}')).toHaveLength(0)
  })
})

describe('websocket-application:list and :delete', () => {
  it('lists a cluster’s applications', async () => {
    const run = await runCloud(['websocket-application:list', 'ws-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'wsa-1', name: 'chat' }])

    // The exporter dropped this route's parameters once; normalize.mjs restores them, and the
    // cluster each application names comes only from `include=server`.
    const request = run.to('GET /websocket-servers/{websocketServer}/applications')[0]

    expect(request?.path).toContain('/websocket-servers/ws-1/applications')
    expect(request?.query.get('include')).toBe('server')
  })

  it('deletes once --force is given', async () => {
    const run = await runCloud(['websocket-application:delete', 'wsa-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /websocket-applications/{websocketApplication}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /websocket-applications/{websocketApplication}')).toHaveLength(1)
  })
})

// One line each — what the API sends, not the labelled series the
// spec describes. An application answers with the same two.
const WEBSOCKET_METRICS = {
  data: {
    connection_count: {
      data: [{ x: '2026-09-23T00:00:00.000000Z', y: 40 }],
      current: 42,
      max: 50,
      average: 38.5,
    },
    message_rate: { data: [{ x: '2026-09-23T00:00:00.000000Z', y: 3.5 }], average: 3.25, max: 9 },
  },
  meta: { period: '24h', available_periods: ['6h', '24h', '3d', '7d', '30d'] },
}

const websocketPayload = (name: string) => ({
  period: '24h',
  availablePeriods: ['6h', '24h', '3d', '7d', '30d'],
  connectionCount: {
    labels: [name],
    average: [42],
    data: [{ x: '2026-09-23T00:00:00.000000Z', y: [40] }],
  },
  messageRate: {
    labels: [name],
    average: [3.25],
    data: [{ x: '2026-09-23T00:00:00.000000Z', y: [3.5] }],
  },
})

describe('websocket-cluster:metrics', () => {
  it('reads current connections and the average message rate', async () => {
    const run = await runCloud(['websocket-cluster:metrics', 'ws-1', '--period=24h'], {
      ...ORGANIZATION,
      ...READ,
      'GET /websocket-servers/{websocketServer}/metrics': WEBSOCKET_METRICS,
    })

    succeeded(run)
    expect(run.to('GET /websocket-servers/{websocketServer}/metrics')[0]?.query.get('period')).toBe(
      '24h',
    )
    expect(run.payload).toEqual(websocketPayload('realtime'))
  })
})

describe('websocket-application:metrics', () => {
  it('reads current connections and the average message rate', async () => {
    const run = await runCloud(['websocket-application:metrics', 'wsa-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /websocket-applications/{websocketApplication}/metrics': WEBSOCKET_METRICS,
    })

    succeeded(run)
    expect(run.to('GET /websocket-applications/{websocketApplication}/metrics')).toHaveLength(1)
    expect(run.payload).toEqual(websocketPayload('chat'))
  })
})
