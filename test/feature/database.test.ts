import { describe, expect, it } from 'vite-plus/test'
import {
  DATABASE_PRESETS,
  many,
  one,
  ORGANIZATION,
  REGIONS,
  rels,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'
import schemas from '../unit/database-schemas.json' with { type: 'json' }

const CLUSTER = res(
  'databases',
  'db-1',
  {
    name: 'primary',
    type: 'laravel_mysql',
    version: '8.0',
    status: 'running',
    region: 'us-east-2',
    cluster_id: null,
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

// Older Serverless Postgres clusters carry Neon's id rather than `db-` and a UUID.
const NEON = res('databases', 'sweet-leaf-47039674', {
  ...CLUSTER.attributes,
  name: 'hybrid',
  type: 'neon_serverless_postgres',
})

// Two clusters, so nothing is picked by default, and a list that honors `filter[name]` as the API
// does: an id searched as a name matches nothing.
const NEON_ROUTES = {
  ...ORGANIZATION,
  'GET /databases/clusters': (request: { query: URLSearchParams }) => {
    const name = request.query.get('filter[name]')

    return many(
      [CLUSTER, NEON].filter(
        (cluster) => name === null || String(cluster.attributes?.name).includes(name),
      ),
    )
  },
  'GET /databases/clusters/{database}': one(NEON),
  'GET /databases/clusters/{database}/databases': many([SCHEMA]),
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
      version: '8.0',
      clusterId: null,
      // Masked by key: `username` is not one of them, and must not be — you cannot connect
      // without it.
      connection: { host: 'db.internal', username: 'forge', password: '*****' },
    })
  })

  it('finds a Serverless Postgres cluster by its Neon id, which has no prefix', async () => {
    const run = await runCloud(['database-cluster:get', NEON.id], NEON_ROUTES)

    succeeded(run)
    expect(run.payload).toMatchObject({ id: NEON.id, name: 'hybrid' })
    expect(run.to('GET /databases/clusters/{database}')[0]?.path).toBe(
      `/databases/clusters/${NEON.id}`,
    )
  })

  it('lists the databases in a cluster named by its Neon id', async () => {
    const run = await runCloud(['database:list', NEON.id], NEON_ROUTES)

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: '4021' }])
    expect(run.to('GET /databases/clusters/{database}/databases')[0]?.path).toBe(
      `/databases/clusters/${NEON.id}/databases`,
    )
  })

  it('publishes the dedicated cluster a database cluster runs on', async () => {
    const run = await runCloud(['database-cluster:get', 'db-1'], {
      ...ORGANIZATION,
      'GET /databases/clusters/{database}': one(
        res('databases', 'db-1', { ...CLUSTER.attributes, cluster_id: 'cluster-1' }),
      ),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'db-1', clusterId: 'cluster-1' })
  })

  it.each([
    [true, true],
    [1, true],
    [0, false],
  ])('reads point-in-time support sent as %j', async (sent, read) => {
    const run = await runCloud(['database-cluster:get', 'db-1'], {
      ...ORGANIZATION,
      'GET /databases/clusters/{database}': one(
        res('databases', 'db-1', { ...CLUSTER.attributes, supports_pitr: sent }),
      ),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ supportsPitr: read })
  })

  it('reads point-in-time support, which the API has sent as a string', async () => {
    const neon = res('databases', 'db-1', {
      ...CLUSTER.attributes,
      supports_pitr: 'true',
      earliest_restore_time: '2026-01-05T00:00:00.000000Z',
    })

    const run = await runCloud(['database-cluster:get', 'db-1'], {
      ...ORGANIZATION,
      'GET /databases/clusters/{database}': one(neon),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      supportsPitr: true,
      earliestRestoreTime: '2026-01-05T00:00:00.000000Z',
    })
  })
})

/** Each type's schema as `/databases/types` sent it, so flags are checked against the real fields. */
const RECORDED_TYPES = {
  'GET /databases/types': {
    data: [
      {
        type: 'laravel_mysql',
        label: 'Laravel MySQL',
        versions: ['8.0', '8.4'],
        regions: ['us-east-2'],
        config_schema: schemas.laravel_mysql,
      },
      {
        type: 'neon_serverless_postgres',
        label: 'Neon Serverless Postgres',
        versions: ['17', '18'],
        regions: ['us-east-2'],
        config_schema: schemas.neon_serverless_postgres,
      },
      {
        type: 'aws_rds_mysql',
        label: 'AWS RDS MySQL',
        versions: ['8.0'],
        regions: ['us-east-2'],
        config_schema: schemas.aws_rds_mysql,
      },
      // Retired: still listed, with nothing left to create.
      {
        type: 'laravel_mysql_84',
        label: 'Laravel MySQL 8.4',
        versions: [],
        regions: ['us-east-2'],
        config_schema: schemas.laravel_mysql,
      },
    ],
  },
}

const CREATE = {
  ...ORGANIZATION,
  ...REGIONS,
  ...RECORDED_TYPES,
  ...DATABASE_PRESETS,
  ...READ,
  'POST /databases/clusters': one(CLUSTER),
}

const create = (...flags: string[]) =>
  runCloud(
    [
      'database-cluster:create',
      '--name=primary',
      '--db-version=8.4',
      '--region=us-east-2',
      ...flags,
    ],
    CREATE,
  )

const sent = (run: Awaited<ReturnType<typeof create>>) =>
  run.to('POST /databases/clusters')[0]?.body as Record<string, unknown> | undefined

describe('database-cluster:create', () => {
  it('starts from the first preset offered when none is named', async () => {
    const run = await create('--type=laravel_mysql')

    succeeded(run)
    expect(sent(run)).toEqual({
      type: 'laravel_mysql',
      version: '8.4',
      name: 'primary',
      region: 'us-east-2',
      config: {
        suspend_seconds: 300,
        retention_days: 1,
        size: 'mysql-flex-512mb',
        storage: 5,
        uses_scheduled_snapshots: true,
        is_public: false,
      },
    })
  })

  it('takes the preset --preset names, in any case', async () => {
    const run = await create('--type=laravel_mysql', '--preset=PROD')

    succeeded(run)
    expect(sent(run)?.['config']).toEqual({
      retention_days: 7,
      size: 'mysql-flex-2gb',
      storage: 20,
      uses_scheduled_snapshots: true,
      is_public: false,
    })
  })

  it('refuses a preset that is not offered, before creating anything', async () => {
    const run = await create('--type=laravel_mysql', '--preset=huge')

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Use one of: dev, prod, scale.')
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
  })

  it('writes config flags over the preset, typed as the schema says', async () => {
    const run = await create(
      '--type=laravel_mysql',
      '--size=mysql-pro-4gb',
      '--storage=50',
      '--is-public=true',
      '--maintenance-window=sun:06:00-sun:06:30',
      '--storage-autoscale-max-gb=null',
    )

    succeeded(run)
    expect(sent(run)?.['config']).toEqual({
      suspend_seconds: 300,
      retention_days: 1,
      size: 'mysql-pro-4gb',
      storage: 50,
      uses_scheduled_snapshots: true,
      is_public: true,
      maintenance_window: 'sun:06:00-sun:06:30',
      storage_autoscale_max_gb: null,
    })
  })

  it('reads fractional compute units on Neon', async () => {
    const run = await runCloud(
      [
        'database-cluster:create',
        '--name=primary',
        '--type=neon_serverless_postgres',
        '--region=us-east-2',
        '--cu-max=2',
        '--suspend-seconds=0',
      ],
      CREATE,
    )

    succeeded(run)
    expect(sent(run)?.['config']).toEqual({
      cu_min: 0.25,
      cu_max: 2,
      suspend_seconds: 0,
      retention_days: 1,
    })
  })

  it('refuses a setting the type does not have', async () => {
    const run = await create('--type=laravel_mysql', '--cu-min=1')

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe('The --cu-min option does not apply to Laravel MySQL clusters.')
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
  })

  it('refuses a value that does not read as the field’s type', async () => {
    const storage = await create('--type=laravel_mysql', '--storage=abc')
    const retention = await create('--type=laravel_mysql', '--retention-days=1.5')

    expect(storage.error?.message).toBe('Invalid --storage value "abc". Must be a whole number.')
    expect(retention.error?.message).toBe(
      'Invalid --retention-days value "1.5". Must be a whole number.',
    )
    expect(storage.to('POST /databases/clusters')).toHaveLength(0)
    expect(retention.to('POST /databases/clusters')).toHaveLength(0)
  })

  it('refuses a misspelled yes or no before any request', async () => {
    const run = await create('--type=laravel_mysql', '--is-public=ture')

    expect(run.exitCode).not.toBe(0)
    expect(run.requests).toHaveLength(0)
  })

  it('sends the dedicated cluster and default-database choice only when given', async () => {
    const given = await create(
      '--type=laravel_mysql',
      '--cluster=cluster-abc',
      '--create-default-database=false',
    )
    const left = await create('--type=laravel_mysql')

    succeeded(given)
    expect(sent(given)).toMatchObject({ cluster_id: 'cluster-abc', create_default_database: false })
    expect(sent(left)).not.toHaveProperty('cluster_id')
    expect(sent(left)).not.toHaveProperty('create_default_database')
  })

  it('accepts a two-character name', async () => {
    const run = await runCloud(
      ['database-cluster:create', '--name=db', '--type=laravel_mysql', '--region=us-east-2'],
      CREATE,
    )

    succeeded(run)
    expect(sent(run)?.['name']).toBe('db')
  })

  it('defaults to the newest version, whatever order the API listed them in', async () => {
    const unordered = {
      'GET /databases/types': {
        data: RECORDED_TYPES['GET /databases/types'].data.map((type) =>
          type.type === 'laravel_mysql' ? { ...type, versions: ['8.4', '5.7', '8.0'] } : type,
        ),
      },
    }

    const run = await runCloud(
      ['database-cluster:create', '--name=primary', '--type=laravel_mysql', '--region=us-east-2'],
      { ...CREATE, ...unordered },
    )

    succeeded(run)
    expect(sent(run)?.['version']).toBe('8.4')
  })

  it('refuses a region the type is not offered in, before creating', async () => {
    const run = await runCloud(
      ['database-cluster:create', '--name=primary', '--type=laravel_mysql', '--region=mars-1'],
      CREATE,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown region [mars-1]')
    expect(run.to('POST /databases/clusters')).toHaveLength(0)
  })

  it('refuses a retired type, pointing at the version flag', async () => {
    const run = await create('--type=laravel_mysql_84')

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('pass the version with --db-version')
    expect(run.to('GET /databases/presets')).toHaveLength(0)
  })

  it('creates an RDS cluster, from flags when the region offers no presets', async () => {
    const run = await runCloud(
      [
        'database-cluster:create',
        '--name=reports',
        '--type=aws_rds_mysql',
        '--region=us-east-2',
        '--size=db.t4g.micro',
        '--storage=20',
        '--is-public=false',
        '--uses-pitr=true',
        '--retention-days=7',
        '--deployment-option=single-az-with-read-replicas',
        '--read-replicas=2',
      ],
      { ...CREATE, 'GET /databases/presets': { data: [] } },
    )

    succeeded(run)
    expect(sent(run)?.['config']).toEqual({
      size: 'db.t4g.micro',
      storage: 20,
      is_public: false,
      uses_pitr: true,
      retention_days: 7,
      deployment_option: 'single-az-with-read-replicas',
      read_replicas: 2,
    })
  })

  it('stops with the field it could not fill when there is no preset to start from', async () => {
    const run = await runCloud(
      ['database-cluster:create', '--name=reports', '--type=aws_rds_mysql', '--region=us-east-2'],
      { ...CREATE, 'GET /databases/presets': { data: [] } },
    )

    expect(run.exitCode).toBe(5)
    expect(run.error?.code).toBe('validation_failed')
    expect(run.error?.message).toContain('--size')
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
    expect(run.payload).toMatchObject({ id: 'db-1', name: 'primary' })
  })

  const updating = (cluster: typeof CLUSTER, ...flags: string[]) =>
    runCloud(['database-cluster:update', 'db-1', ...flags, '--force'], {
      ...ORGANIZATION,
      ...RECORDED_TYPES,
      'GET /databases/clusters/{database}': one(cluster),
      'PATCH /databases/clusters/{database}': one(cluster),
    })

  it('sets storage autoscaling, and turns it off with null', async () => {
    const set = await updating(CLUSTER, '--storage-autoscale-max-gb=100')
    const off = await updating(CLUSTER, '--storage-autoscale-max-gb=null')

    succeeded(set)
    succeeded(off)
    expect(set.to('PATCH /databases/clusters/{database}')[0]?.body).toMatchObject({
      config: { storage_autoscale_max_gb: 100 },
    })
    expect(off.to('PATCH /databases/clusters/{database}')[0]?.body).toMatchObject({
      config: { storage_autoscale_max_gb: null },
    })
  })

  it('sets read replicas alongside the deployment option', async () => {
    const rds = res('databases', 'db-1', {
      ...CLUSTER.attributes,
      type: 'aws_rds_mysql',
      config: { size: 'db.t4g.micro', storage: 20, deployment_option: 'single-az' },
    })

    const run = await updating(
      rds,
      '--deployment-option=single-az-with-read-replicas',
      '--read-replicas=2',
    )

    succeeded(run)
    expect(run.to('PATCH /databases/clusters/{database}')[0]?.body).toEqual({
      config: {
        size: 'db.t4g.micro',
        storage: 20,
        deployment_option: 'single-az-with-read-replicas',
        read_replicas: 2,
      },
    })
  })
})

describe('database-cluster:list', () => {
  it('passes filters to the API, and leaves a blank one out', async () => {
    const run = await runCloud(
      [
        'database-cluster:list',
        '--type=neon_serverless_postgres',
        '--region=us-east-2',
        '--status=available',
      ],
      { ...ORGANIZATION, ...READ },
    )
    const blank = await runCloud(['database-cluster:list', '--status='], {
      ...ORGANIZATION,
      ...READ,
    })

    succeeded(run)
    succeeded(blank)

    const query = run.to('GET /databases/clusters')[0]?.query

    expect(query?.get('filter[type]')).toBe('neon_serverless_postgres')
    expect(query?.get('filter[region]')).toBe('us-east-2')
    expect(query?.get('filter[status]')).toBe('available')
    expect(blank.to('GET /databases/clusters')[0]?.query.has('filter[status]')).toBe(false)
  })

  it('sends a name filter', async () => {
    const run = await runCloud(['database-cluster:list', '--name=prim'], {
      ...ORGANIZATION,
      ...READ,
    })

    succeeded(run)
    expect(run.to('GET /databases/clusters')[0]?.query.get('filter[name]')).toBe('prim')
  })

  it('finds a cluster by name through the filter', async () => {
    const run = await runCloud(['database-cluster:get', 'primary'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'db-1', name: 'primary' })
    expect(run.to('GET /databases/clusters')[0]?.query.get('filter[name]')).toBe('primary')
  })

  it('refuses a status the API does not have, before any request', async () => {
    const run = await runCloud(['database-cluster:list', '--status=sleeping'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown --status [sleeping]')
    expect(run.to('GET /databases/clusters')).toHaveLength(0)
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

  it('emits the re-fetched snapshot, not the listed summary, when found by name', async () => {
    const listed = res('databaseSnapshots', 'snap-1', {
      name: 'nightly',
      created_at: '2026-01-02T03:04:05.000000Z',
    })

    const run = await runCloud(['database-snapshot:get', 'db-1', 'nightly'], {
      ...ORGANIZATION,
      ...READ,
      'GET /databases/clusters/{database}/snapshots': many([listed]),
    })

    succeeded(run)
    expect(run.to('GET /database-snapshots/{databaseSnapshot}')[0]?.path).toBe(
      '/database-snapshots/snap-1',
    )
    expect(run.payload).toMatchObject({
      id: 'snap-1',
      name: 'nightly',
      status: 'available',
      createdAt: '2026-01-02T03:04:05.000000Z',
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
    expect(run.to('POST /databases/clusters/{database}/restore')[0]?.body).not.toHaveProperty(
      'restore_time',
    )
  })

  it('restores to a point in time, and sends no snapshot', async () => {
    const run = await runCloud(
      ['database-restore:create', 'db-1', 'restored', '--point-in-time=2026-01-02T03:04:05Z'],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /databases/clusters/{database}/restore': one(CLUSTER),
      },
    )

    succeeded(run)
    expect(run.to('POST /databases/clusters/{database}/restore')[0]?.body).toEqual({
      name: 'restored',
      restore_time: '2026-01-02T03:04:05Z',
    })
  })

  it('refuses headless with neither a snapshot nor a moment, before restoring', async () => {
    const run = await runCloud(['database-restore:create', 'db-1', 'restored'], {
      ...ORGANIZATION,
      ...READ,
      'POST /databases/clusters/{database}/restore': one(CLUSTER),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--snapshot or --point-in-time')
    expect(run.to('POST /databases/clusters/{database}/restore')).toHaveLength(0)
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

  it('waits out "please wait" while the schema delete settles, then deletes the cluster', async () => {
    let attempts = 0

    const run = await runCloud(['database-cluster:delete', 'db-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /databases/clusters/{database}/databases/{schema}': { status: 204 },
      'DELETE /databases/clusters/{database}': () =>
        ++attempts === 1
          ? {
              status: 422,
              body: {
                message: 'Please wait a few seconds before deleting the cluster.',
                errors: { global: ['Please wait a few seconds before deleting the cluster.'] },
              },
            }
          : { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /databases/clusters/{database}')).toHaveLength(2)
    expect(run.payload).toEqual({ message: 'Database cluster deleted.' })
  }, 20_000)

  it('waits out "please wait" on a schema delete too, rather than failing the cluster delete', async () => {
    let attempts = 0

    const run = await runCloud(['database-cluster:delete', 'db-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /databases/clusters/{database}/databases/{schema}': () =>
        ++attempts === 1
          ? {
              status: 422,
              body: {
                message: 'Please wait a few seconds before deleting the database.',
                errors: { global: ['Please wait a few seconds before deleting the database.'] },
              },
            }
          : { status: 204 },
      'DELETE /databases/clusters/{database}': { status: 204 },
    })

    succeeded(run)
    expect(attempts).toBeGreaterThan(1)
    expect(run.to('DELETE /databases/clusters/{database}')).toHaveLength(1)
    expect(run.payload).toEqual({ message: 'Database cluster deleted.' })
  }, 20_000)
})

describe('database-cluster:start', () => {
  it('starts the cluster and emits it re-fetched', async () => {
    const run = await runCloud(['database-cluster:start', 'primary'], {
      ...ORGANIZATION,
      ...READ,
      'POST /databases/clusters/{database}/start': one(CLUSTER),
    })

    succeeded(run)
    expect(run.to('POST /databases/clusters/{database}/start')).toHaveLength(1)
    expect(run.to('POST /databases/clusters/{database}/start')[0]?.path).toContain(
      '/databases/clusters/db-1/start',
    )
    expect(run.payload).toMatchObject({
      id: 'db-1',
      name: 'primary',
      connection: { password: '*****' },
    })
    expect(run.requests.map((request) => request.method).slice(-2)).toEqual(['POST', 'GET'])
  })

  it('reports why the API refused', async () => {
    const run = await runCloud(['database-cluster:start', 'db-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /databases/clusters/{database}/start': {
        status: 422,
        body: {
          message: 'The database cluster is already running.',
          errors: { global: ['The database cluster is already running.'] },
        },
      },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('The database cluster is already running.')
  })
})

describe('database-cluster:stop', () => {
  it('refuses without --force when nobody can confirm', async () => {
    const run = await runCloud(['database-cluster:stop', 'db-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /databases/clusters/{database}/stop': one(CLUSTER),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to('POST /databases/clusters/{database}/stop')).toHaveLength(0)
  })

  it('stops the cluster once --force is given and emits it', async () => {
    const run = await runCloud(['database-cluster:stop', 'db-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'POST /databases/clusters/{database}/stop': one(CLUSTER),
    })

    succeeded(run)
    expect(run.to('POST /databases/clusters/{database}/stop')).toHaveLength(1)
    expect(run.payload).toMatchObject({ id: 'db-1', name: 'primary', type: 'laravel_mysql' })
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
      connections: [],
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
      // Measured only on AWS RDS; anything else sends `[]`.
      connections: null,
    })
  })

  it('reads connections where the cluster measures them', async () => {
    const run = await runCloud(['database-cluster:metrics', 'db-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /databases/clusters/{database}/metrics': {
        ...METRICS,
        data: {
          ...METRICS.data,
          connections: {
            data: [{ x: '2026-09-23T00:00:00.000000Z', y: 12 }],
            current: 12,
            max: 40,
          },
        },
      },
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      connections: {
        labels: ['primary'],
        average: [12],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [12] }],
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
