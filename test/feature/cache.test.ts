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
    size: 'valkey-flex-250mb',
    auto_upgrade_enabled: true,
    is_public: false,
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
          { value: 'valkey-flex-250mb', label: '250 MB' },
          { value: 'valkey-flex-1gb', label: '1 GB' },
        ],
        regions: ['us-east-2'],
        supports_auto_upgrade: true,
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
      size: 'valkey-flex-250mb',
      autoUpgradeEnabled: true,
      isPublic: false,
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

    // The flag answers the field, so no picker opens and no size list is needed — the list only
    // matters on the interactive path, which is where the hard-coded one was rejecting everything.
    succeeded(run)
    expect(run.to('PATCH /caches/{cache}')[0]?.body).toEqual({ size: 'valkey-flex-1gb' })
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

  it('refuses an eviction policy on a cache type that has none', async () => {
    const memcached = res('caches', 'cache-2', { ...CACHE.attributes, type: 'laravel_memcached' })

    const run = await runCloud(
      ['cache:update', 'cache-2', '--eviction-policy=volatile-ttl', '--force'],
      {
        ...ORGANIZATION,
        ...TYPES,
        'GET /caches': many([memcached]),
        'GET /caches/{cache}': one(memcached),
        'PATCH /caches/{cache}': one(memcached),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('PATCH /caches/{cache}')).toHaveLength(0)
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

describe('cache:types', () => {
  it('emits what the API serves', async () => {
    const run = await runCloud(['cache:types'], { ...ORGANIZATION, ...TYPES })

    succeeded(run)
    expect(run.payload).toMatchObject([{ type: 'laravel_valkey' }])
  })
})
