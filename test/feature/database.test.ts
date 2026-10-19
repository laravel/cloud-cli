import { describe, expect, it } from 'vite-plus/test'
import { many, one, ORGANIZATION, REGIONS, rels, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const CLUSTER = res(
  'databases',
  'db-1',
  {
    name: 'primary',
    type: 'laravel_mysql',
    status: 'running',
    region: 'us-east-2',
    config: { size: 'mysql-flex-512mb', storage: 10, retention_days: 7 },
    connection: { host: 'db.internal', username: 'forge', password: 'hunter2' },
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { databases: rels('databaseSchemas', ['4021']) },
)

// A schema id is numeric, not prefixed — a made-up `dbs-1` resolves by listing the cluster and
// never reaches the id path this covers.
const SCHEMA = res('databaseSchemas', '4021', {
  name: 'store',
  status: 'available',
  created_at: '2026-01-02T03:04:05.000000Z',
})

const SNAPSHOT = res('databaseSnapshots', 'snap-1', {
  name: 'nightly',
  description: 'Before the migration',
  type: 'manual',
  status: 'available',
  storage_bytes: 1_048_576,
  pitr_enabled: true,
  pitr_ends_at: '2026-01-09T03:04:05.000000Z',
  completed_at: '2026-01-02T03:14:05.000000Z',
  created_at: '2026-01-02T03:04:05.000000Z',
})

const TYPES = {
  'GET /databases/types': {
    data: [
      {
        type: 'laravel_mysql',
        label: 'Laravel MySQL',
        versions: ['8.0', '8.4'],
        regions: ['us-east-2'],
        config_schema: [
          {
            name: 'size',
            type: 'string',
            required: true,
            description: 'Size',
            enum: ['mysql-flex-512mb'],
          },
          {
            name: 'storage',
            type: 'integer',
            required: true,
            description: 'Storage',
            min: 10,
            max: 100,
          },
          {
            name: 'retention_days',
            type: 'integer',
            required: true,
            description: 'Retention',
            min: 0,
            max: 30,
          },
        ],
      },
    ],
  },
}

const READ = {
  'GET /databases/clusters': many([CLUSTER]),
  'GET /databases/clusters/{database}': one(CLUSTER),
  'GET /databases/clusters/{database}/databases': many([SCHEMA]),
  'GET /databases/clusters/{database}/databases/{schema}': one(SCHEMA),
  'GET /databases/clusters/{database}/snapshots': many([SNAPSHOT]),
  'GET /database-snapshots/{databaseSnapshot}': one(SNAPSHOT),
}

describe('database-cluster:get', () => {
  it('emits the contract shape, with the connection masked by key', async () => {
    const run = await runCloud(['database-cluster:get', 'db-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'db-1',
      name: 'primary',
      type: 'laravel_mysql',
      // Masked by key: `username` is not one of them, and must not be — you cannot connect
      // without it.
      connection: { host: 'db.internal', username: 'forge', password: '*****' },
    })
  })
})

describe('database-cluster:create', () => {
  it('stops with the field it could not fill rather than sending a body the API will reject', async () => {
    // **A cluster cannot be created headlessly.** `config.*` is declared to the form so a 422 can
    // name it, but no flag carries it, so a script gets this far and no further. Pinned as it
    // stands: the shape to keep is exit 5 and a message naming the field, whatever flags arrive
    // later.
    const run = await runCloud(
      [
        'database-cluster:create',
        '--name=primary',
        '--type=laravel_mysql',
        '--db-version=8.4',
        '--region=us-east-2',
      ],
      { ...ORGANIZATION, ...REGIONS, ...TYPES, ...READ, 'POST /databases/clusters': one(CLUSTER) },
    )

    expect(run.exitCode).toBe(5)
    expect(run.error?.code).toBe('validation_failed')
    expect(run.error?.message).toContain('config.size')
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
  })
})

describe('database-cluster:update', () => {
  it('sends only what the flags named, inside config', async () => {
    const run = await runCloud(['database-cluster:update', 'db-1', '--storage=20', '--force'], {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /databases/clusters/{database}': one(CLUSTER),
    })

    succeeded(run)
    // `config` is replaced whole, not merged, so the settings that are not changing ride along.
    expect(run.to('PATCH /databases/clusters/{database}')[0]?.body).toEqual({
      config: { size: 'mysql-flex-512mb', storage: 20, retention_days: 7 },
    })
  })
})

describe('database:create and :list', () => {
  it('creates a schema inside the cluster', async () => {
    const run = await runCloud(['database:create', 'db-1', '--name=store'], {
      ...ORGANIZATION,
      ...READ,
      'POST /databases/clusters/{database}/databases': one(SCHEMA),
    })

    succeeded(run)
    expect(run.to('POST /databases/clusters/{database}/databases')[0]?.body).toMatchObject({
      name: 'store',
    })
  })

  it('fetches a schema by id under its cluster, rather than listing the cluster', async () => {
    const run = await runCloud(['database:get', 'db-1', '4021'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: '4021', name: 'store', status: 'available' })
    expect(run.to('GET /databases/clusters/{database}/databases/{schema}')).toHaveLength(1)
    expect(run.to('GET /databases/clusters/{database}/databases')).toHaveLength(0)
  })
})

describe('database-snapshot:create and :get', () => {
  it('stops without a name, rather than sending an empty one', async () => {
    const run = await runCloud(['database-snapshot:create', 'db-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /databases/clusters/{database}/snapshots': one(SNAPSHOT),
    })

    expect(run.exitCode).toBe(5)
    expect(run.error?.message).toContain('name')
    expect(run.to('POST /databases/clusters/{database}/snapshots')).toHaveLength(0)
  })

  it('sends the name and description from flags, and leaves an absent description out', async () => {
    const routes = {
      ...ORGANIZATION,
      ...READ,
      'POST /databases/clusters/{database}/snapshots': one(SNAPSHOT),
    }

    const described = await runCloud(
      ['database-snapshot:create', 'db-1', '--name=nightly', '--description=Before the migration'],
      routes,
    )

    succeeded(described)
    expect(described.to('POST /databases/clusters/{database}/snapshots')[0]?.body).toEqual({
      name: 'nightly',
      description: 'Before the migration',
    })

    const bare = await runCloud(['database-snapshot:create', 'db-1', '--name=nightly'], routes)

    succeeded(bare)
    expect(bare.to('POST /databases/clusters/{database}/snapshots')[0]?.body).toEqual({
      name: 'nightly',
    })
  })

  it('re-fetches a snapshot, because a listed one carries no status', async () => {
    const run = await runCloud(['database-snapshot:get', 'db-1', 'snap-1'], {
      ...ORGANIZATION,
      ...READ,
    })

    succeeded(run)
    expect(run.to('GET /database-snapshots/{databaseSnapshot}')).not.toHaveLength(0)
    expect(run.payload).toMatchObject({
      id: 'snap-1',
      status: 'available',
      description: 'Before the migration',
      type: 'manual',
      storageBytes: 1_048_576,
      pitrEnabled: true,
      pitrEndsAt: '2026-01-09T03:04:05.000000Z',
      completedAt: '2026-01-02T03:14:05.000000Z',
    })
  })
})

describe('database-restore:create', () => {
  it('restores from a snapshot', async () => {
    const run = await runCloud(
      ['database-restore:create', 'db-1', 'restored', '--snapshot=snap-1'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /databases/clusters/{database}/restore': one(CLUSTER),
      },
    )

    succeeded(run)
    expect(run.to('POST /databases/clusters/{database}/restore')[0]?.body).toMatchObject({
      name: 'restored',
      database_snapshot_id: 'snap-1',
    })
  })
})

describe('the database list and delete siblings', () => {
  it('lists clusters, schemas and snapshots', async () => {
    const clusters = await runCloud(['database-cluster:list'], { ...ORGANIZATION, ...READ })
    const schemas = await runCloud(['database:list', 'db-1'], { ...ORGANIZATION, ...READ })
    const snapshots = await runCloud(['database-snapshot:list', 'db-1'], {
      ...ORGANIZATION,
      ...READ,
    })

    succeeded(clusters)
    succeeded(schemas)
    succeeded(snapshots)
    expect(clusters.payload).toMatchObject([{ id: 'db-1' }])
    expect(schemas.payload).toMatchObject([{ id: '4021', name: 'store', status: 'available' }])
    expect(snapshots.payload).toMatchObject([{ id: 'snap-1', name: 'nightly' }])
  })

  it('deletes a schema through its cluster, and a snapshot directly', async () => {
    const schema = await runCloud(['database:delete', 'db-1', '4021', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /databases/clusters/{database}/databases/{schema}': { status: 204 },
    })

    const snapshot = await runCloud(['database-snapshot:delete', 'db-1', 'snap-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /database-snapshots/{databaseSnapshot}': { status: 204 },
    })

    succeeded(schema)
    succeeded(snapshot)
    expect(schema.to('DELETE /databases/clusters/{database}/databases/{schema}')).toHaveLength(1)
    expect(snapshot.to('DELETE /database-snapshots/{databaseSnapshot}')).toHaveLength(1)
  })

  it('deletes a cluster’s schemas before the cluster itself', async () => {
    const run = await runCloud(['database-cluster:delete', 'db-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /databases/clusters/{database}/databases/{schema}': { status: 204 },
      'DELETE /databases/clusters/{database}': { status: 204 },
    })

    succeeded(run)
    expect(
      run.requests.filter((request) => request.method === 'DELETE').map((request) => request.path),
    ).toEqual(['/databases/clusters/db-1/databases/4021', '/databases/clusters/db-1'])
  })
})

describe('database-cluster:metrics', () => {
  // Every metric is one line with its own summary beside it — the shape `DatabaseMetricsProps`
  // builds, not the labelled series the spec describes. `replica_lag` is always `[]` here.
  const METRICS = {
    data: {
      cpu_usage: {
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: 0.04 }],
        average: 0.04,
        max: 0.09,
      },
      compute_hours: { data: [{ x: '2026-09-23T00:00:00.000000Z', y: 0.33 }], total: 7.92 },
      memory_usage: {
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: 268435456 }],
        current: 268435456,
        min: 0,
        max: 536870912,
      },
      writes: { data: [{ x: '2026-09-23T00:00:00.000000Z', y: 1024 }], total: 24576 },
      storage_usage: { data: [{ x: '2026-09-23T00:00:00.000000Z', y: 5e8 }], current: 5e8 },
      replica_lag: [],
    },
    meta: { period: '24h', available_periods: ['6h', '24h', '3d', '7d', '30d'] },
  }

  it('reads each line with the summary that metric carries', async () => {
    const run = await runCloud(['database-cluster:metrics', 'db-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /databases/clusters/{database}/metrics': METRICS,
    })

    succeeded(run)
    expect(run.to('GET /databases/clusters/{database}/metrics')[0]?.query.has('period')).toBe(false)
    expect(run.payload).toEqual({
      period: '24h',
      availablePeriods: ['6h', '24h', '3d', '7d', '30d'],
      cpuUsage: {
        labels: ['primary'],
        average: [0.04],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [0.04] }],
      },
      computeHours: {
        labels: ['primary'],
        average: [7.92],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [0.33] }],
      },
      memoryUsage: {
        labels: ['primary'],
        average: [268435456],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [268435456] }],
      },
      writes: {
        labels: ['primary'],
        average: [24576],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [1024] }],
      },
      storageUsage: {
        labels: ['primary'],
        average: [5e8],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [5e8] }],
      },
    })
  })
})

describe('database:open', () => {
  // Only the refusal: the accepted path hands a URL to the desktop, which a test must not do.
  it('refuses a scheme that is not a database client', async () => {
    const hostile = {
      ...CLUSTER,
      attributes: {
        ...CLUSTER.attributes,
        connection: { protocol: 'x-launcher', hostname: 'db.internal', port: 3306 },
      },
    }

    const run = await runCloud(['database:open', 'db-1', '4021'], {
      ...ORGANIZATION,
      ...READ,
      'GET /databases/clusters/{database}': one(hostile),
    })

    expect(run.exitCode).not.toBe(0)
    // Plain: backticks are for the human line, and this is the JSON one.
    expect(run.error?.message).toContain('x-launcher')
    expect(run.error?.message).not.toContain('`')
  })
})

describe('database-cluster:types', () => {
  it('emits every type the API sent, retired ones included', async () => {
    const retired = {
      type: 'neon_serverless_postgres_16',
      label: 'Retired',
      versions: [],
      regions: [],
      config_schema: [],
    }

    const run = await runCloud(['database-cluster:types'], {
      ...ORGANIZATION,
      'GET /databases/types': { data: [...TYPES['GET /databases/types'].data, retired] },
    })

    succeeded(run)
    expect(run.payload).toMatchObject([
      { type: 'laravel_mysql', label: 'Laravel MySQL', versions: ['8.0', '8.4'] },
      { type: 'neon_serverless_postgres_16', versions: [] },
    ])
  })
})
