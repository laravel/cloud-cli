import { describe, expect, it } from 'vite-plus/test'
import { many, one, ORGANIZATION, REGIONS, rels, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const CACHE = res(
  'caches',
  'cache-1',
  {
    type: 'laravel_valkey',
    name: 'sessions',
    status: 'running',
    region: 'us-east-2',
    cluster_id: null,
    size: 'valkey-flex-250mb',
    auto_upgrade_enabled: true,
    is_public: false,
    public_access_status: null,
    eviction_policy: 'volatile-lru',
    uses_hibernation: true,
    hibernation_timeout: 10,
    created_at: '2026-01-02T03:04:05.000000Z',
    connection: { host: 'cache.internal', port: 6379, password: 'hunter2' },
  },
  { environments: rels('environments', ['env-1']) },
)

const TYPES = {
  'GET /caches/types': {
    data: [
      {
        type: 'laravel_valkey',
        label: 'Valkey',
        sizes: [
          { value: 'valkey-flex-250mb', label: '250 MB', supports_hibernation: true },
          { value: 'valkey-flex-1gb', label: '1 GB', supports_hibernation: true },
          { value: 'valkey-pro.1gb', label: '1 GB Pro', supports_hibernation: false },
        ],
        regions: ['us-east-2'],
        supports_auto_upgrade: true,
        supports_eviction_policy: true,
        supports_hibernation: true,
      },
      {
        type: 'aws_elasticache_valkey',
        label: 'ElastiCache Valkey',
        sizes: [
          { value: 'elasticache.cache.t4g.micro', label: 'Micro', supports_hibernation: false },
        ],
        regions: ['us-east-2'],
        supports_auto_upgrade: false,
        supports_eviction_policy: false,
        supports_hibernation: false,
      },
    ],
  },
}

const READ = {
  'GET /caches': many([CACHE]),
  'GET /caches/{cache}': one(CACHE),
}

describe('cache:list and cache:get', () => {
  it('emits the contract shape, with the connection masked', async () => {
    const run = await runCloud(['cache:get', 'cache-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toEqual({
      id: 'cache-1',
      type: 'laravel_valkey',
      name: 'sessions',
      status: 'running',
      region: 'us-east-2',
      clusterId: null,
      size: 'valkey-flex-250mb',
      autoUpgradeEnabled: true,
      isPublic: false,
      publicAccessStatus: null,
      evictionPolicy: 'volatile-lru',
      usesHibernation: true,
      hibernationTimeout: 10,
      createdAt: '2026-01-02T03:04:05.000000Z',
      connection: { host: 'cache.internal', port: 6379, password: '*****' },
      environmentIds: ['env-1'],
    })
  })

  it('shows the connection whole under --show-sensitive', async () => {
    const run = await runCloud(['cache:get', 'cache-1', '--show-sensitive'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.payload).toMatchObject({ connection: { password: 'hunter2' } })
  })

  it('publishes the dedicated cluster a cache runs on', async () => {
    const run = await runCloud(['cache:get', 'cache-1'], {
      ...ORGANIZATION,
      'GET /caches/{cache}': one(
        res('caches', 'cache-1', { ...CACHE.attributes, cluster_id: 'cluster-1' }),
      ),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ id: 'cache-1', clusterId: 'cluster-1' })
  })

  it('publishes the state of an ElastiCache public endpoint', async () => {
    const run = await runCloud(['cache:get', 'cache-1'], {
      ...ORGANIZATION,
      'GET /caches/{cache}': one(
        res('caches', 'cache-1', {
          ...CACHE.attributes,
          type: 'aws_elasticache_valkey',
          is_public: true,
          public_access_status: 'enabling',
        }),
      ),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ isPublic: true, publicAccessStatus: 'enabling' })
  })
})

describe('cache:create', () => {
  it('sends the body the API takes', async () => {
    const run = await runCloud(
      [
        'cache:create',
        '--name=sessions',
        '--type=laravel_valkey',
        '--size=valkey-flex-250mb',
        '--region=us-east-2',
        '--auto-upgrade-enabled=true',
        '--is-public=false',
        '--eviction-policy=allkeys-lru',
      ],
      { ...ORGANIZATION, ...REGIONS, ...TYPES, ...READ, 'POST /caches': one(CACHE) },
    )

    succeeded(run)
    expect(run.to('POST /caches')[0]?.body).toEqual({
      name: 'sessions',
      type: 'laravel_valkey',
      size: 'valkey-flex-250mb',
      region: 'us-east-2',
      // Booleans, not the strings the flags arrived as.
      auto_upgrade_enabled: true,
      is_public: false,
      eviction_policy: 'allkeys-lru',
    })
    expect(run.payload).toMatchObject({
      id: 'cache-1',
      name: 'sessions',
      connection: { password: '*****' },
    })
  })

  it('leaves scale to zero to Cloud and defaults the eviction policy when nobody says', async () => {
    const run = await runCloud(
      [
        'cache:create',
        '--name=sessions',
        '--type=laravel_valkey',
        '--size=valkey-flex-250mb',
        '--region=us-east-2',
        '--auto-upgrade-enabled=true',
        '--is-public=false',
      ],
      { ...ORGANIZATION, ...REGIONS, ...TYPES, ...READ, 'POST /caches': one(CACHE) },
    )

    succeeded(run)

    const body = run.to('POST /caches')[0]?.body

    expect(body).toMatchObject({ eviction_policy: 'allkeys-lru' })
    expect(body).not.toHaveProperty('uses_hibernation')
    expect(body).not.toHaveProperty('hibernation_timeout')
  })

  it('sends no eviction policy for a type without one, and the dedicated cluster when named', async () => {
    const run = await runCloud(
      [
        'cache:create',
        '--name=sessions',
        '--type=aws_elasticache_valkey',
        '--size=elasticache.cache.t4g.micro',
        '--region=us-east-2',
        '--auto-upgrade-enabled=false',
        '--is-public=false',
        '--cluster-id=cluster-1',
      ],
      { ...ORGANIZATION, ...REGIONS, ...TYPES, ...READ, 'POST /caches': one(CACHE) },
    )

    succeeded(run)
    expect(run.to('POST /caches')[0]?.body).toEqual({
      name: 'sessions',
      type: 'aws_elasticache_valkey',
      size: 'elasticache.cache.t4g.micro',
      region: 'us-east-2',
      auto_upgrade_enabled: false,
      is_public: false,
      cluster_id: 'cluster-1',
    })
  })

  it('reads yes and no in their usual spellings, and refuses anything else', async () => {
    const routes = { ...ORGANIZATION, ...REGIONS, ...TYPES, ...READ, 'POST /caches': one(CACHE) }
    const base = [
      'cache:create',
      '--name=sessions',
      '--type=laravel_valkey',
      '--size=valkey-flex-250mb',
      '--region=us-east-2',
      '--eviction-policy=allkeys-lru',
      '--auto-upgrade-enabled=NO',
    ]

    const yes = await runCloud([...base, '--is-public=yes'], routes)

    succeeded(yes)
    expect(yes.to('POST /caches')[0]?.body).toMatchObject({
      auto_upgrade_enabled: false,
      is_public: true,
    })

    // Read loosely, this would be false. A typo is not an answer.
    const typo = await runCloud([...base, '--is-public=ture'], routes)

    expect(typo.exitCode).toBe(2)
    expect(typo.error?.code).toBe('invalid_usage')
    expect(typo.to('POST /caches')).toHaveLength(0)
  })

  it('sends scale to zero as the two fields it is to the API', async () => {
    const run = await runCloud(
      [
        'cache:create',
        '--name=sessions',
        '--type=laravel_valkey',
        '--size=valkey-flex-250mb',
        '--region=us-east-2',
        '--auto-upgrade-enabled=true',
        '--is-public=false',
        '--eviction-policy=allkeys-lru',
        '--scale-to-zero=15',
      ],
      { ...ORGANIZATION, ...REGIONS, ...TYPES, ...READ, 'POST /caches': one(CACHE) },
    )

    succeeded(run)
    expect(run.to('POST /caches')[0]?.body).toMatchObject({
      uses_hibernation: true,
      hibernation_timeout: 15,
    })
  })

  it('refuses a size the chosen type does not offer', async () => {
    const run = await runCloud(
      [
        'cache:create',
        '--name=sessions',
        '--type=laravel_valkey',
        '--size=250mb',
        '--region=us-east-2',
        '--auto-upgrade-enabled=true',
        '--is-public=false',
        '--eviction-policy=allkeys-lru',
      ],
      { ...ORGANIZATION, ...REGIONS, ...TYPES, ...READ, 'POST /caches': one(CACHE) },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('valkey-flex-250mb')
    expect(run.to('POST /caches')).toHaveLength(0)
  })

  it('sends scale to zero even where our own rule says the type cannot, and reports the 422', async () => {
    // What `/caches/types` says a type has decides what is asked; Cloud decides what is allowed.
    const run = await runCloud(
      [
        'cache:create',
        '--name=sessions',
        '--type=upstash_redis',
        '--size=250mb',
        '--region=us-east-2',
        '--auto-upgrade-enabled=false',
        '--is-public=false',
        '--scale-to-zero=15',
      ],
      {
        ...ORGANIZATION,
        ...REGIONS,
        ...TYPES,
        ...READ,
        'POST /caches': {
          status: 422,
          body: {
            message: 'Scale to zero is not available for this cache type.',
            errors: { uses_hibernation: ['Scale to zero is not available for this cache type.'] },
          },
        },
      },
    )

    expect(run.to('POST /caches')).toHaveLength(1)
    expect(run.to('POST /caches')[0]?.body).toMatchObject({
      uses_hibernation: true,
      hibernation_timeout: 15,
    })
    expect(run.exitCode).toBe(5)
    expect(run.error?.message).toContain('Scale to zero is not available')
  })
})

describe('cache:create on a type without auto upgrade', () => {
  it('sends --auto-upgrade-enabled as given, and reports the 422', async () => {
    // It used to be replaced with `false` in silence, creating a cache nobody asked for.
    const run = await runCloud(
      [
        'cache:create',
        '--name=sessions',
        '--type=upstash_redis',
        '--size=upstash-250mb',
        '--region=us-east-2',
        '--auto-upgrade-enabled=true',
        '--is-public=false',
      ],
      {
        ...ORGANIZATION,
        ...REGIONS,
        'GET /caches/types': {
          data: [
            {
              type: 'upstash_redis',
              label: 'Upstash Redis',
              sizes: [{ value: 'upstash-250mb', label: '250 MB' }],
              regions: ['us-east-2'],
              supports_auto_upgrade: false,
            },
          ],
        },
        'POST /caches': {
          status: 422,
          body: {
            message: 'Automatically upsize is not available for this cache type.',
            errors: {
              auto_upgrade_enabled: ['Automatically upsize is not available for this cache type.'],
            },
          },
        },
      },
    )

    expect(run.to('POST /caches')).toHaveLength(1)
    expect(run.to('POST /caches')[0]?.body).toMatchObject({ auto_upgrade_enabled: true })
    expect(run.exitCode).toBe(5)
    expect(run.error?.message).toContain('Automatically upsize is not available')
  })
})

describe('cache:update', () => {
  it('reads the allowed sizes from the API rather than a list of its own', async () => {
    // A hard-coded list here held the retired names and rejected every resize with
    // "The selected size is invalid" while create, which reads `/caches/types`, worked.
    const run = await runCloud(['cache:update', 'cache-1', '--size=valkey-flex-1gb', '--force'], {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /caches/{cache}': one(CACHE),
    })

    // The flag answers the field, and the list is still fetched: it is what the answer is checked
    // against, so `--size=bogus` is refused here rather than by the API.
    succeeded(run)
    expect(run.to('GET /caches/types')).toHaveLength(1)
    expect(run.to('PATCH /caches/{cache}')[0]?.body).toEqual({ size: 'valkey-flex-1gb' })
    expect(run.payload).toMatchObject({
      id: 'cache-1',
      name: 'sessions',
      connection: { password: '*****' },
    })
  })

  it('sends false when the flag says false, rather than taking it as not passed', async () => {
    const run = await runCloud(['cache:update', 'cache-1', '--is-public=false', '--force'], {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /caches/{cache}': one(CACHE),
    })

    succeeded(run)
    expect(run.to('PATCH /caches/{cache}')[0]?.body).toEqual({ is_public: false })
  })

  it('refuses a size the type does not offer, and names the ones it does', async () => {
    const run = await runCloud(['cache:update', 'cache-1', '--size=250mb', '--force'], {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /caches/{cache}': one(CACHE),
    })

    expect(run.exitCode).not.toBe(0)
    // `250mb` is in the spec's `CacheSize` enum — it is one of the retired names — so nothing but
    // the list the API just served would have caught it.
    expect(run.error?.message).toContain('valkey-flex-250mb')
    expect(run.to('PATCH /caches/{cache}')).toHaveLength(0)
  })

  it('sends a boolean flag as a boolean, not the string it arrived as', async () => {
    const run = await runCloud(['cache:update', 'cache-1', '--is-public=true', '--force'], {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /caches/{cache}': one(CACHE),
    })

    expect(run.to('PATCH /caches/{cache}')[0]?.body).toEqual({ is_public: true })
  })

  it('sends the eviction policy, which create could set and update could not', async () => {
    const run = await runCloud(
      ['cache:update', 'cache-1', '--eviction-policy=volatile-ttl', '--force'],
      { ...ORGANIZATION, ...TYPES, ...READ, 'PATCH /caches/{cache}': one(CACHE) },
    )

    succeeded(run)
    expect(run.to('PATCH /caches/{cache}')[0]?.body).toEqual({ eviction_policy: 'volatile-ttl' })
  })

  it('refuses an eviction policy the API does not take, before sending', async () => {
    const run = await runCloud(['cache:update', 'cache-1', '--eviction-policy=random', '--force'], {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /caches/{cache}': one(CACHE),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown eviction policy [random]')
    expect(run.to('PATCH /caches/{cache}')).toHaveLength(0)
  })

  it('allows an eviction policy on ElastiCache, which is not only a Valkey setting', async () => {
    // The API allows an eviction policy on Valkey and both ElastiCache types. A Valkey-only rule
    // here refused two the API accepts.
    const elasticache = res('caches', 'cache-3', {
      ...CACHE.attributes,
      type: 'aws_elasticache_redis',
    })

    const run = await runCloud(
      ['cache:update', 'cache-3', '--eviction-policy=noeviction', '--force'],
      {
        ...ORGANIZATION,
        ...TYPES,
        'GET /caches': many([elasticache]),
        'GET /caches/{cache}': one(elasticache),
        'PATCH /caches/{cache}': one(elasticache),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /caches/{cache}')[0]?.body).toEqual({ eviction_policy: 'noeviction' })
  })

  it('sends both scale-to-zero fields, and only the switch when it is turned off', async () => {
    const routes = {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /caches/{cache}': one(CACHE),
    }

    const on = await runCloud(['cache:update', 'cache-1', '--scale-to-zero=20', '--force'], routes)
    const off = await runCloud(
      ['cache:update', 'cache-1', '--scale-to-zero=false', '--force'],
      routes,
    )

    succeeded(on)
    succeeded(off)
    // The timeout is required when the switch is on and meaningless when it is off.
    expect(on.to('PATCH /caches/{cache}')[0]?.body).toEqual({
      uses_hibernation: true,
      hibernation_timeout: 20,
    })
    expect(off.to('PATCH /caches/{cache}')[0]?.body).toEqual({ uses_hibernation: false })
  })

  it.each(['-1', '61'])(
    'refuses a scale-to-zero delay of %s minutes, outside what a cache takes',
    async (minutes) => {
      const run = await runCloud(
        ['cache:update', 'cache-1', `--scale-to-zero=${minutes}`, '--force'],
        { ...ORGANIZATION, ...TYPES, ...READ, 'PATCH /caches/{cache}': one(CACHE) },
      )

      expect(run.exitCode).not.toBe(0)
      expect(run.error?.message).toContain('between 1 and 60')
      expect(run.to('PATCH /caches/{cache}')).toHaveLength(0)
    },
  )

  it('refuses a scale-to-zero delay it cannot read as minutes', async () => {
    const run = await runCloud(['cache:update', 'cache-1', '--scale-to-zero=true', '--force'], {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /caches/{cache}': one(CACHE),
    })

    expect(run.exitCode).not.toBe(0)
    // `true` is not a duration, and `Number(true)` is 1 — which would quietly mean one minute.
    expect(run.error?.message).toContain('between 1 and 60')
    expect(run.to('PATCH /caches/{cache}')).toHaveLength(0)
  })

  it('sends an eviction policy our rule says the type lacks, and lets the API refuse it', async () => {
    const upstash = res('caches', 'cache-2', { ...CACHE.attributes, type: 'upstash_redis' })

    const run = await runCloud(
      ['cache:update', 'cache-2', '--eviction-policy=volatile-ttl', '--force'],
      {
        ...ORGANIZATION,
        ...TYPES,
        'GET /caches': many([upstash]),
        'GET /caches/{cache}': one(upstash),
        'PATCH /caches/{cache}': {
          status: 422,
          body: {
            message: 'Eviction policy settings are not available for this cache type.',
            errors: {
              eviction_policy: ['Eviction policy settings are not available for this cache type.'],
            },
          },
        },
      },
    )

    // Sent, not refused here: the rule that says which type has an eviction policy is a mirror of
    // Cloud's enum and was wrong once already.
    // Once. A refusal no answer can change is reported, not replayed.
    expect(run.to('PATCH /caches/{cache}')).toHaveLength(1)
    expect(run.to('PATCH /caches/{cache}')[0]?.body).toEqual({ eviction_policy: 'volatile-ttl' })
    expect(run.exitCode).toBe(5)
    expect(run.error?.message).toContain('not available for this cache type')
  })
})

describe('cache:delete', () => {
  it('deletes once --force is given', async () => {
    const run = await runCloud(['cache:delete', 'cache-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /caches/{cache}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /caches/{cache}')).toHaveLength(1)
  })
})

const withStatus = (status: string) =>
  res('caches', 'cache-1', { ...CACHE.attributes, status }, CACHE.relationships)

describe('cache:start', () => {
  it('starts the cache and emits what the API answered', async () => {
    const run = await runCloud(['cache:start', 'sessions'], {
      ...ORGANIZATION,
      ...READ,
      'POST /caches/{cache}/start': one(withStatus('available')),
    })

    succeeded(run)
    expect(run.to('POST /caches/{cache}/start')).toHaveLength(1)
    expect(run.to('POST /caches/{cache}/start')[0]?.path).toContain('/caches/cache-1/start')
    expect(run.payload).toMatchObject({
      id: 'cache-1',
      name: 'sessions',
      status: 'available',
      connection: { password: '*****' },
      environmentIds: ['env-1'],
    })
  })

  it('reports why the API refused', async () => {
    const run = await runCloud(['cache:start', 'cache-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /caches/{cache}/start': {
        status: 422,
        body: {
          message: 'The cache is already running.',
          errors: { global: ['The cache is already running.'] },
        },
      },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.stderr).toContain('The cache is already running.')
  })
})

describe('cache:stop', () => {
  it('refuses without --force when nobody can confirm', async () => {
    const run = await runCloud(['cache:stop', 'cache-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /caches/{cache}/stop': one(withStatus('stopped')),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to('POST /caches/{cache}/stop')).toHaveLength(0)
  })

  it('stops the cache once --force is given and emits it', async () => {
    const run = await runCloud(['cache:stop', 'cache-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'POST /caches/{cache}/stop': one(withStatus('stopped')),
    })

    succeeded(run)
    expect(run.to('POST /caches/{cache}/stop')).toHaveLength(1)
    expect(run.payload).toMatchObject({ id: 'cache-1', name: 'sessions', status: 'stopped' })
  })
})

describe('cache:types', () => {
  it('emits what the API serves, capabilities included', async () => {
    const run = await runCloud(['cache:types'], { ...ORGANIZATION, ...TYPES })

    succeeded(run)
    expect(run.payload).toMatchObject([
      {
        type: 'laravel_valkey',
        supportsEvictionPolicy: true,
        supportsHibernation: true,
        sizes: [
          { value: 'valkey-flex-250mb', supportsHibernation: true },
          { value: 'valkey-flex-1gb', supportsHibernation: true },
          { value: 'valkey-pro.1gb', supportsHibernation: false },
        ],
      },
      { type: 'aws_elasticache_valkey', supportsEvictionPolicy: false, supportsHibernation: false },
    ])
  })
})

describe('cache:list filters', () => {
  it('sends the filters it was given, and nothing for a blank one', async () => {
    const run = await runCloud(
      ['cache:list', '--type=laravel_valkey', '--region=us-east-2', '--status=available', '--json'],
      { ...ORGANIZATION, ...READ },
    )

    succeeded(run)

    const query = run.to('GET /caches')[0]?.query

    expect(query?.get('filter[type]')).toBe('laravel_valkey')
    expect(query?.get('filter[region]')).toBe('us-east-2')
    expect(query?.get('filter[status]')).toBe('available')

    const blank = await runCloud(['cache:list', '--status=', '--json'], {
      ...ORGANIZATION,
      ...READ,
    })

    succeeded(blank)
    expect(blank.to('GET /caches')[0]?.query.has('filter[status]')).toBe(false)
  })

  it('refuses a status the API does not have before asking', async () => {
    const run = await runCloud(['cache:list', '--status=sleeping', '--json'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('available')
    expect(run.to('GET /caches')).toHaveLength(0)
  })
})

describe('cache:metrics', () => {
  // Hits and misses and throughput are several lines; size and bandwidth are one each, with no
  // labels — the shape `CacheMetricsProps` builds, not the one the spec describes.
  const METRICS = {
    data: {
      hits_and_misses: {
        labels: ['Hits', 'Misses'],
        average: [12.5, 0.5],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [12.5, 0.5] }],
      },
      throughput: {
        labels: ['Reads', 'Writes', 'Commands'],
        average: [10, 2, 14],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [10, 2, 14] }],
      },
      size: {
        data: [
          { x: '2026-09-23T00:00:00.000000Z', y: 1000 },
          { x: '2026-09-23T00:20:00.000000Z', y: 2000 },
        ],
        total: 2000,
      },
      bandwidth_usage: { data: [{ x: '2026-09-23T00:00:00.000000Z', y: 300 }], total: 90000 },
    },
    meta: { period: '24h', available_periods: ['6h', '24h', '3d', '7d', '30d'] },
  }

  it('reads both shapes into one, each line named for the cache', async () => {
    const run = await runCloud(['cache:metrics', 'cache-1', '--period=24h'], {
      ...ORGANIZATION,
      ...READ,
      'GET /caches/{cache}/metrics': METRICS,
    })

    succeeded(run)
    expect(run.to('GET /caches/{cache}/metrics')[0]?.query.get('period')).toBe('24h')
    expect(run.payload).toEqual({
      period: '24h',
      availablePeriods: ['6h', '24h', '3d', '7d', '30d'],
      hitsAndMisses: {
        labels: ['Hits', 'Misses'],
        average: [12.5, 0.5],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [12.5, 0.5] }],
      },
      throughput: {
        labels: ['Reads', 'Writes', 'Commands'],
        average: [10, 2, 14],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [10, 2, 14] }],
      },
      size: {
        labels: ['sessions'],
        average: [2000],
        data: [
          { x: '2026-09-23T00:00:00.000000Z', y: [1000] },
          { x: '2026-09-23T00:20:00.000000Z', y: [2000] },
        ],
      },
      bandwidthUsage: {
        labels: ['sessions'],
        average: [90000],
        data: [{ x: '2026-09-23T00:00:00.000000Z', y: [300] }],
      },
    })
  })

  it('refuses a period it does not know before asking', async () => {
    const run = await runCloud(['cache:metrics', 'cache-1', '--period=1y'], {
      ...ORGANIZATION,
      ...READ,
      'GET /caches/{cache}/metrics': METRICS,
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.to('GET /caches/{cache}/metrics')).toHaveLength(0)
  })
})

describe('idempotency keys', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

  it('sends a fresh key with every POST and PATCH, and none with a GET', async () => {
    const create = await runCloud(
      [
        'cache:create',
        '--name=sessions',
        '--type=laravel_valkey',
        '--size=valkey-flex-250mb',
        '--region=us-east-2',
        '--auto-upgrade-enabled=true',
        '--is-public=false',
        '--eviction-policy=allkeys-lru',
      ],
      { ...ORGANIZATION, ...REGIONS, ...TYPES, ...READ, 'POST /caches': one(CACHE) },
    )
    const update = await runCloud(['cache:update', 'cache-1', '--is-public=false', '--force'], {
      ...ORGANIZATION,
      ...TYPES,
      ...READ,
      'PATCH /caches/{cache}': one(CACHE),
    })

    succeeded(create)
    succeeded(update)

    const created = create.to('POST /caches')[0]?.headers['idempotency-key']
    const updated = update.to('PATCH /caches/{cache}')[0]?.headers['idempotency-key']

    expect(created).toMatch(UUID)
    expect(updated).toMatch(UUID)
    expect(updated).not.toBe(created)
    expect(create.to('GET /caches/types')[0]?.headers['idempotency-key']).toBeUndefined()
  })
})
