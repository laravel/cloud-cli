import { describe, expect, it } from 'vite-plus/test'
import { many, one, ORGANIZATION, REGIONS, rel, rels, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const CLUSTER = res(
  'websocketServers',
  'ws-1',
  {
    name: 'realtime',
    type: 'reverb',
    region: 'us-east-2',
    status: 'running',
    max_connections: 1000,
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

describe('websocket-cluster:create', () => {
  it('sends the type the PHP hides inside its request class', async () => {
    // The body omitted `type` and 422'd on every run; nothing but a look at the request found it.
    const run = await runCloud(
      [
        'websocket-cluster:create',
        '--name=realtime',
        '--region=us-east-2',
        '--max-connections=1000',
      ],
      { ...ORGANIZATION, ...REGIONS, ...READ, 'POST /websocket-servers': one(CLUSTER) },
    )

    succeeded(run)
    expect(run.to('POST /websocket-servers')[0]?.body).toMatchObject({
      name: 'realtime',
      region: 'us-east-2',
      type: 'reverb',
    })
  })
})

describe('websocket-application:get', () => {
  it('masks the secret and leaves the key alone', async () => {
    // `key` is the public client key that belongs in front-end config. Masking it breaks
    // `websocket-application:get --json | jq .key`, and the PHP never did.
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
})

describe('websocket-application:update', () => {
  it('sends what it asked for, not only the name', async () => {
    // The PHP prompts for origins, ping interval and activity timeout and then sends a body
    // carrying only the name.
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

describe('websocket-cluster:get, :list and :update', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['websocket-cluster:get', 'ws-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'ws-1',
      name: 'realtime',
      type: 'reverb',
      region: 'us-east-2',
      // A string, because the PHP DTO types it as one and `--json` is contract.
      maxConnections: '1000',
      applicationIds: ['wsa-1'],
    })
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
  })
})

describe('websocket-application:list and :delete', () => {
  it('lists a cluster’s applications', async () => {
    const run = await runCloud(['websocket-application:list', 'ws-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'wsa-1', name: 'chat' }])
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
