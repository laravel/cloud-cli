import { describe, expect, it } from 'vite-plus/test'
import { many, one, ORGANIZATION, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const SECRET = res('secrets', 'scrt-1', {
  key: 'SIGNING_KEY',
  notes: 'Rotated on release',
  created_at: '2026-01-02T03:04:05.000000Z',
  updated_at: '2026-01-03T03:04:05.000000Z',
})

/** A real X25519 public key: the sealer rejects anything that is not 32 bytes. */
const PUBLIC_KEY = one(
  res('secretPublicKeys', 'key-1', { public_key: 'E75P6uryBMf9M1j8nAByGIHRdCeBKCJ+xnTzf3/pe20=' }),
)

const READ = { 'GET /secrets': many([SECRET]) }

describe('secret:list', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['secret:list'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toEqual([
      {
        id: 'scrt-1',
        key: 'SIGNING_KEY',
        notes: 'Rotated on release',
        createdAt: '2026-01-02T03:04:05.000000Z',
        updatedAt: '2026-01-03T03:04:05.000000Z',
      },
    ])
  })
})

describe('secret:create', () => {
  it('seals the value before sending it, and never sends the plaintext', async () => {
    const run = await runCloud(
      ['secret:create', '--name=SIGNING_KEY', '--value=hunter2', '--notes=Rotated'],
      {
        ...ORGANIZATION,
        ...READ,
        'GET /secrets/public-key': PUBLIC_KEY,
        'POST /secrets': one(SECRET),
      },
    )

    succeeded(run)

    const body = run.to('POST /secrets')[0]?.body as Record<string, unknown>

    expect(body.key).toBe('SIGNING_KEY')
    expect(JSON.stringify(body)).not.toContain('hunter2')
    expect(body.value).toEqual(expect.any(String))
  })

  it('keeps the value out of a headless rejection, which lands in CI logs', async () => {
    const run = await runCloud(['secret:create', '--name=SIGNING_KEY', '--value=hunter2'], {
      ...ORGANIZATION,
      ...READ,
      'GET /secrets/public-key': PUBLIC_KEY,
      'POST /secrets': {
        status: 422,
        body: { message: 'The value is invalid.', errors: { value: ['The value is invalid.'] } },
      },
    })

    expect(run.exitCode).toBe(5)
    expect(run.stderr).not.toContain('hunter2')
  })
  // A secret manager such as `op read` writes long after the moment a guess waits for.
  it('waits for a slow writer when told the value is coming on STDIN', async () => {
    const run = await runCloud(
      ['secret:create', '--name=SIGNING_KEY', '--value-stdin'],
      {
        ...ORGANIZATION,
        ...READ,
        'GET /secrets/public-key': PUBLIC_KEY,
        'POST /secrets': one(SECRET),
      },
      { stdin: 'hunter2\n', stdinAfter: 2500 },
    )

    succeeded(run)

    const body = run.to('POST /secrets')[0]?.body as Record<string, unknown>

    expect(body.value).toEqual(expect.any(String))
    expect(JSON.stringify(body)).not.toContain('hunter2')
    expect(run.payload).toMatchObject({ key: 'SIGNING_KEY' })
  }, 10_000)

  it('refuses --value-stdin when nothing was piped, before creating anything', async () => {
    const run = await runCloud(
      ['secret:create', '--name=SIGNING_KEY', '--value-stdin'],
      {
        ...ORGANIZATION,
        ...READ,
        'GET /secrets/public-key': PUBLIC_KEY,
        'POST /secrets': one(SECRET),
      },
      { stdin: '' },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'validation_failed' })
    expect(run.to('POST /secrets')).toHaveLength(0)
  })

  it('sends no notes as null rather than an empty string', async () => {
    const run = await runCloud(['secret:create', '--name=SIGNING_KEY', '--value=hunter2'], {
      ...ORGANIZATION,
      ...READ,
      'GET /secrets/public-key': PUBLIC_KEY,
      'POST /secrets': one(SECRET),
    })

    succeeded(run)
    expect(run.to('POST /secrets')[0]?.body).toMatchObject({ key: 'SIGNING_KEY', notes: null })
  })

  it('refuses --value with --value-stdin', async () => {
    const run = await runCloud(
      ['secret:create', '--name=SIGNING_KEY', '--value=hunter2', '--value-stdin'],
      { ...ORGANIZATION, ...READ, 'POST /secrets': one(SECRET) },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /secrets')).toHaveLength(0)
  })
})

describe('secret:update', () => {
  it('sends only what the flags named', async () => {
    const run = await runCloud(['secret:update', 'scrt-1', '--notes=Rotated again', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'GET /secrets/public-key': PUBLIC_KEY,
      'PATCH /secrets/{secret}': one(SECRET),
    })

    succeeded(run)
    // `key` rides along on every update: the API requires it, so a notes-only change resends the
    // name it already had.
    expect(run.to('PATCH /secrets/{secret}')[0]?.body).toEqual({
      key: 'SIGNING_KEY',
      notes: 'Rotated again',
    })
    expect(run.payload).toMatchObject({ id: 'scrt-1', key: 'SIGNING_KEY' })
  })

  it('seals a new value beside a new name', async () => {
    const run = await runCloud(
      ['secret:update', 'scrt-1', '--name=SIGNING_SECRET', '--value=hunter2', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'GET /secrets/public-key': PUBLIC_KEY,
        'PATCH /secrets/{secret}': one(SECRET),
      },
    )

    succeeded(run)

    const body = run.to('PATCH /secrets/{secret}')[0]?.body as Record<string, unknown>

    expect(body).toEqual({
      key: 'SIGNING_SECRET',
      key_pair_id: 'key-1',
      value: expect.any(String),
    })
    expect(JSON.stringify(body)).not.toContain('hunter2')
  })

  it('waits for a slow writer when told the new value is coming on STDIN', async () => {
    const run = await runCloud(
      ['secret:update', 'scrt-1', '--value-stdin', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'GET /secrets/public-key': PUBLIC_KEY,
        'PATCH /secrets/{secret}': one(SECRET),
      },
      { stdin: 'hunter2\n', stdinAfter: 2500 },
    )

    succeeded(run)

    const body = run.to('PATCH /secrets/{secret}')[0]?.body as Record<string, unknown>

    expect(body).toEqual({ key: 'SIGNING_KEY', key_pair_id: 'key-1', value: expect.any(String) })
    expect(JSON.stringify(body)).not.toContain('hunter2')
  }, 10_000)

  it('keeps the new value out of a headless rejection, which lands in CI logs', async () => {
    const run = await runCloud(['secret:update', 'scrt-1', '--value=hunter2', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'GET /secrets/public-key': PUBLIC_KEY,
      'PATCH /secrets/{secret}': {
        status: 422,
        body: { message: 'The value is invalid.', errors: { value: ['The value is invalid.'] } },
      },
    })

    expect(run.exitCode).toBe(5)
    expect(run.stderr).toContain('The value is invalid')
    expect(run.stderr).not.toContain('hunter2')
  })
})

describe('secret:delete', () => {
  it('deletes once --force is given', async () => {
    const run = await runCloud(['secret:delete', 'scrt-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /secrets/{secret}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /secrets/{secret}')).toHaveLength(1)
    expect(run.payload).toEqual({ message: 'Secret deleted.' })
  })
})

describe('environment-secret:attach, :detach and :list', () => {
  const ENVIRONMENT = res(
    'environments',
    'env-1',
    { name: 'production', slug: 'production', vanity_domain: 'store.laravel.cloud' },
    { application: { data: { type: 'applications', id: 'app-1' } } },
  )

  const APPLICATION = res('applications', 'app-1', { name: 'Store', slug: 'store' })

  const ROUTES = {
    ...ORGANIZATION,
    ...READ,
    'GET /applications': many([APPLICATION]),
    'GET /applications/{application}': one(APPLICATION),
    'GET /applications/{application}/environments': many([ENVIRONMENT], [APPLICATION]),
    'GET /environments/{environment}': one(ENVIRONMENT, [APPLICATION, SECRET]),
  }

  it('attaches by id, sending the list the API takes', async () => {
    const run = await runCloud(['environment-secret:attach', 'env-1', 'scrt-1'], {
      ...ROUTES,
      'POST /environments/{environment}/secrets': one(ENVIRONMENT, [APPLICATION]),
    })

    succeeded(run)
    expect(run.to('POST /environments/{environment}/secrets')[0]?.body).toEqual({
      secrets: ['scrt-1'],
    })
  })

  it('refuses a secret id it cannot find, before attaching anything', async () => {
    const run = await runCloud(['environment-secret:attach', 'env-1', 'scrt-1', 'scrt-9'], {
      ...ROUTES,
      'POST /environments/{environment}/secrets': one(ENVIRONMENT, [APPLICATION]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unable to resolve secret: scrt-9')
    expect(run.to('POST /environments/{environment}/secrets')).toHaveLength(0)
  })

  it('detaches each secret by id, once --force is given', async () => {
    const run = await runCloud(['environment-secret:detach', 'env-1', 'scrt-1', '--force'], {
      ...ROUTES,
      'DELETE /environments/{environment}/secrets/{secret}': one(ENVIRONMENT, [APPLICATION]),
    })

    succeeded(run)
    expect(
      run.to('DELETE /environments/{environment}/secrets/{secret}').map((request) => request.path),
    ).toEqual(['/environments/env-1/secrets/scrt-1'])
    expect(run.payload).toMatchObject({ id: 'env-1' })
  })

  it('refuses to detach without --force when nobody can confirm', async () => {
    const run = await runCloud(['environment-secret:detach', 'env-1', 'scrt-1'], {
      ...ROUTES,
      'DELETE /environments/{environment}/secrets/{secret}': one(ENVIRONMENT, [APPLICATION]),
    })

    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to('DELETE /environments/{environment}/secrets/{secret}')).toHaveLength(0)
  })

  it('refuses a secret that is not attached, before detaching anything', async () => {
    const run = await runCloud(
      ['environment-secret:detach', 'env-1', 'scrt-1', 'scrt-9', '--force'],
      {
        ...ROUTES,
        'DELETE /environments/{environment}/secrets/{secret}': one(ENVIRONMENT, [APPLICATION]),
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('scrt-9')
    expect(run.to('DELETE /environments/{environment}/secrets/{secret}')).toHaveLength(0)
  })

  it('lists what is attached to the environment', async () => {
    const run = await runCloud(['environment-secret:list', 'env-1'], ROUTES)

    // There is no endpoint for an environment's secrets; they arrive as an include on a second
    // fetch of the environment itself.
    succeeded(run)
    expect(
      run
        .to('GET /environments/{environment}')
        .some((request) => request.query.get('include')?.includes('secrets') === true),
    ).toBe(true)
    expect(run.payload).toMatchObject([{ id: 'scrt-1', key: 'SIGNING_KEY' }])
  })
})
