import { describe, expect, it } from 'vite-plus/test'
import { many, one, ORGANIZATION, REGIONS, rels, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const BUCKET = res(
  'filesystems',
  'fls-1',
  {
    name: 'uploads',
    type: 's3',
    status: 'active',
    visibility: 'private',
    jurisdiction: 'us',
    location_hint: 'automatic',
    endpoint: 'https://uploads.laravel.cloud',
    url: 'https://uploads.laravel.cloud',
    // The flat list is one field of the CORS rule, which the API sends whole beside it.
    allowed_origins: ['https://store.example.com'],
    cors_settings: {
      allowed_origins: ['https://store.example.com'],
      allowed_methods: ['GET'],
      allowed_headers: ['*'],
      expose_headers: [],
      max_age_seconds: 3600,
    },
    created_at: '2026-01-02T03:04:05.000000Z',
  },
  { keys: rels('filesystemKeys', ['flsk-1']) },
)

const KEY = res('filesystemKeys', 'flsk-1', {
  name: 'deploy',
  permission: 'read_write',
  created_at: '2026-01-02T03:04:05.000000Z',
  access_key_id: 'AKIAEXAMPLE',
  access_key_secret: 'super-secret',
})

const READ = {
  'GET /buckets': many([BUCKET]),
  'GET /buckets/{filesystem}': one(BUCKET),
  'GET /buckets/{filesystem}/keys': many([KEY]),
  'GET /bucket-keys/{filesystemKey}': one(KEY),
}

describe('bucket:get', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['bucket:get', 'fls-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toEqual({
      id: 'fls-1',
      name: 'uploads',
      type: 's3',
      status: 'active',
      visibility: 'private',
      jurisdiction: 'us',
      locationHint: 'automatic',
      endpoint: 'https://uploads.laravel.cloud',
      url: 'https://uploads.laravel.cloud',
      allowedOrigins: ['https://store.example.com'],
      corsSettings: {
        allowed_origins: ['https://store.example.com'],
        allowed_methods: ['GET'],
        allowed_headers: ['*'],
        expose_headers: [],
        max_age_seconds: 3600,
      },
      createdAt: '2026-01-02T03:04:05.000000Z',
      keyIds: ['flsk-1'],
    })
  })

  it('passes a type and jurisdiction it does not know through as they are', async () => {
    const unknown = res('filesystems', 'fls-1', {
      ...BUCKET.attributes,
      type: 'some_new_type',
      jurisdiction: 'fedramp',
    })
    const run = await runCloud(['bucket:get', 'fls-1'], {
      ...ORGANIZATION,
      ...READ,
      'GET /buckets/{filesystem}': one(unknown),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ type: 'some_new_type', jurisdiction: 'fedramp' })
  })
})

describe('bucket:create', () => {
  it('sends the body the API takes', async () => {
    const run = await runCloud(
      [
        'bucket:create',
        '--name=uploads',
        '--visibility=private',
        '--jurisdiction=us',
        '--key-name=deploy',
        '--key-permission=read_write',
        '--allowed-origins=https://store.example.com',
      ],
      { ...ORGANIZATION, ...REGIONS, ...READ, 'POST /buckets': one(BUCKET) },
    )

    succeeded(run)
    expect(run.to('POST /buckets')[0]?.body).toEqual({
      name: 'uploads',
      visibility: 'private',
      jurisdiction: 'us',
      key_name: 'deploy',
      key_permission: 'read_write',
      // Not the deprecated top-level `allowed_origins`.
      cors_settings: { allowed_origins: ['https://store.example.com'] },
    })
    expect(run.payload).toMatchObject({ id: 'fls-1', name: 'uploads', visibility: 'private' })
  })

  it('sends the CORS settings beside the origins, and no rule when none were given', async () => {
    const run = await runCloud(
      [
        'bucket:create',
        '--name=uploads',
        '--visibility=private',
        '--jurisdiction=us',
        '--key-name=deploy',
        '--key-permission=read_write',
        '--allowed-methods=GET',
        '--allowed-headers=Content-Type, Authorization',
      ],
      { ...ORGANIZATION, ...REGIONS, ...READ, 'POST /buckets': one(BUCKET) },
    )

    succeeded(run)
    expect(run.to('POST /buckets')[0]?.body).toMatchObject({
      cors_settings: {
        allowed_methods: ['GET'],
        allowed_headers: ['Content-Type', 'Authorization'],
      },
    })

    const bare = await runCloud(
      [
        'bucket:create',
        '--name=uploads',
        '--visibility=private',
        '--jurisdiction=us',
        '--key-name=deploy',
        '--key-permission=read_write',
      ],
      { ...ORGANIZATION, ...REGIONS, ...READ, 'POST /buckets': one(BUCKET) },
    )

    succeeded(bare)
    expect(bare.to('POST /buckets')[0]?.body).not.toHaveProperty('cors_settings')
  })

  it('places the bucket automatically unless told where', async () => {
    const BASE = [
      'bucket:create',
      '--name=uploads',
      '--key-name=deploy',
      '--key-permission=read_write',
    ]
    const ROUTES = { ...ORGANIZATION, ...REGIONS, ...READ, 'POST /buckets': one(BUCKET) }

    const automatic = await runCloud(BASE, ROUTES)
    const western = await runCloud([...BASE, '--location-hint=weur'], ROUTES)
    const pinned = await runCloud([...BASE, '--jurisdiction=eu'], ROUTES)
    const pinnedWithHint = await runCloud(
      [...BASE, '--jurisdiction=eu', '--location-hint=automatic'],
      ROUTES,
    )

    for (const run of [automatic, western, pinned, pinnedWithHint]) {
      succeeded(run)
    }

    expect(automatic.to('POST /buckets')[0]?.body).toMatchObject({ location_hint: 'automatic' })
    expect(western.to('POST /buckets')[0]?.body).toMatchObject({ location_hint: 'weur' })
    expect(pinned.to('POST /buckets')[0]?.body).not.toHaveProperty('location_hint')
    expect(pinnedWithHint.to('POST /buckets')[0]?.body).toMatchObject({
      location_hint: 'automatic',
    })
  })

  it('refuses a jurisdiction the API does not take', async () => {
    const run = await runCloud(
      [
        'bucket:create',
        '--name=uploads',
        '--visibility=private',
        '--jurisdiction=mars',
        '--key-name=deploy',
        '--key-permission=read_write',
      ],
      { ...ORGANIZATION, ...REGIONS, ...READ, 'POST /buckets': one(BUCKET) },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /buckets')).toHaveLength(0)
  })
})

describe('bucket:update', () => {
  it('sends only what the flags named', async () => {
    const run = await runCloud(['bucket:update', 'fls-1', '--visibility=public', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /buckets/{filesystem}': one(BUCKET),
    })

    succeeded(run)
    expect(run.to('PATCH /buckets/{filesystem}')[0]?.body).toEqual({ visibility: 'public' })
    expect(run.payload).toMatchObject({ id: 'fls-1', name: 'uploads' })
  })

  it('sends only the CORS settings named, as the types the API takes', async () => {
    const run = await runCloud(
      [
        'bucket:update',
        'fls-1',
        '--allowed-methods=get, head',
        '--max-age=600',
        '--expose-headers=',
        '--force',
      ],
      { ...ORGANIZATION, ...READ, 'PATCH /buckets/{filesystem}': one(BUCKET) },
    )

    succeeded(run)
    // Cloud merges into the rule the bucket has, so what is left out is left alone.
    expect(run.to('PATCH /buckets/{filesystem}')[0]?.body).toEqual({
      cors_settings: { allowed_methods: ['GET', 'HEAD'], max_age_seconds: 600, expose_headers: [] },
    })
  })

  it('clears the max age with an empty value', async () => {
    const run = await runCloud(['bucket:update', 'fls-1', '--max-age=', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /buckets/{filesystem}': one(BUCKET),
    })

    succeeded(run)
    expect(run.to('PATCH /buckets/{filesystem}')[0]?.body).toEqual({
      cors_settings: { max_age_seconds: null },
    })
  })

  it('refuses a method the API does not take', async () => {
    const run = await runCloud(
      ['bucket:update', 'fls-1', '--allowed-methods=GET,PATCH', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /buckets/{filesystem}': one(BUCKET),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ message: expect.stringContaining('Unknown method [PATCH]') })
    expect(run.to('PATCH /buckets/{filesystem}')).toHaveLength(0)
  })

  it('refuses a visibility the API does not take', async () => {
    const run = await runCloud(['bucket:update', 'fls-1', '--visibility=secret', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /buckets/{filesystem}': one(BUCKET),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({
      message: expect.stringContaining('Unknown visibility [secret]'),
    })
    expect(run.to('PATCH /buckets/{filesystem}')).toHaveLength(0)
  })
})

describe('bucket-key:get', () => {
  it('masks the secret access key, and reveals it under --show-sensitive', async () => {
    const masked = await runCloud(['bucket-key:get', 'fls-1', 'flsk-1'], {
      ...ORGANIZATION,
      ...READ,
    })
    const revealed = await runCloud(['bucket-key:get', 'fls-1', 'flsk-1', '--show-sensitive'], {
      ...ORGANIZATION,
      ...READ,
    })

    succeeded(masked)
    expect(masked.payload).toMatchObject({ accessKeyId: 'AKIAEXAMPLE', secretAccessKey: '*****' })
    expect(revealed.payload).toMatchObject({ secretAccessKey: 'super-secret' })
  })

  it('fetches the key itself, because a listed one carries no secret access key', async () => {
    const run = await runCloud(['bucket-key:get', 'fls-1', 'flsk-1'], {
      ...ORGANIZATION,
      ...READ,
    })

    expect(run.to('GET /bucket-keys/{filesystemKey}')).not.toHaveLength(0)
  })
})

describe('bucket-key:create', () => {
  it('sends the body the API takes', async () => {
    const run = await runCloud(
      ['bucket-key:create', 'fls-1', '--name=deploy', '--permission=read_write'],
      { ...ORGANIZATION, ...READ, 'POST /buckets/{filesystem}/keys': one(KEY) },
    )

    succeeded(run)
    expect(run.to('POST /buckets/{filesystem}/keys')[0]?.body).toMatchObject({ name: 'deploy' })
  })

  it('masks the secret access key in the payload unless asked', async () => {
    // The create is the only response that carries the secret, so a JSON run is the one chance to
    // keep it — but only when it says so.
    const routes = { ...ORGANIZATION, ...READ, 'POST /buckets/{filesystem}/keys': one(KEY) }
    const args = ['bucket-key:create', 'fls-1', '--name=deploy', '--permission=read_write']

    const masked = await runCloud(args, routes)
    const revealed = await runCloud([...args, '--show-sensitive'], routes)

    succeeded(masked)
    expect(masked.payload).toMatchObject({ accessKeyId: 'AKIAEXAMPLE', secretAccessKey: '*****' })
    expect(revealed.payload).toMatchObject({ secretAccessKey: 'super-secret' })
  })

  it('refuses a permission the API does not take, before sending', async () => {
    const run = await runCloud(
      ['bucket-key:create', 'fls-1', '--name=deploy', '--permission=admin'],
      { ...ORGANIZATION, ...READ, 'POST /buckets/{filesystem}/keys': one(KEY) },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unknown permission [admin]')
    expect(run.to('POST /buckets/{filesystem}/keys')).toHaveLength(0)
  })
})

describe('bucket:delete', () => {
  it('deletes the keys before the bucket', async () => {
    const run = await runCloud(['bucket:delete', 'fls-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /bucket-keys/{filesystemKey}': { status: 204 },
      'DELETE /buckets/{filesystem}': { status: 204 },
    })

    succeeded(run)

    const order = run.requests
      .filter((request) => request.method === 'DELETE')
      .map((request) => request.path)

    expect(order).toEqual(['/bucket-keys/flsk-1', '/buckets/fls-1'])
  })
})

describe('bucket:list and the key siblings', () => {
  it('lists buckets', async () => {
    const run = await runCloud(['bucket:list'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'fls-1', name: 'uploads' }])
  })

  it('lists a bucket’s keys with the secret masked', async () => {
    const run = await runCloud(['bucket-key:list', 'fls-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'flsk-1', secretAccessKey: '*****' }])
  })

  it('updates a key’s name', async () => {
    const run = await runCloud(['bucket-key:update', 'fls-1', 'flsk-1', '--name=ci', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'PATCH /bucket-keys/{filesystemKey}': one(KEY),
    })

    succeeded(run)
    expect(run.to('PATCH /bucket-keys/{filesystemKey}')[0]?.body).toEqual({ name: 'ci' })
    expect(run.payload).toMatchObject({
      id: 'flsk-1',
      name: 'deploy',
      permission: 'read_write',
      createdAt: '2026-01-02T03:04:05.000000Z',
    })
  })

  it('deletes a key once --force is given', async () => {
    const run = await runCloud(['bucket-key:delete', 'fls-1', 'flsk-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /bucket-keys/{filesystemKey}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /bucket-keys/{filesystemKey}')).toHaveLength(1)
  })
})
