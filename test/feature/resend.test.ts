import { describe, expect, it } from 'vite-plus/test'
import { application, environment, many, one, ORGANIZATION, rel, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const RESEND = {
  from_address: 'hello@example.com',
  from_name: 'Store',
  key_name: 'laravel-cloud-env-1',
}

/** Attached to `staging`, not to `production`. */
const PRODUCTION = res(
  'environments',
  'env-1',
  {
    ...environment().attributes,
    resend: null,
    environment_variables: [
      { key: 'MAIL_MAILER', value: 'log' },
      { key: 'APP_ENV', value: 'production' },
    ],
  },
  { application: rel('applications', 'app-1') },
)

const STAGING = res(
  'environments',
  'env-2',
  { ...environment({ name: 'staging' }).attributes, resend: RESEND },
  { application: rel('applications', 'app-1') },
)

/** Resend attached to `staging` with no sender set, which the API reports as nulls. */
const UNSET = res(
  'environments',
  'env-2',
  {
    ...environment({ name: 'staging' }).attributes,
    resend: { ...RESEND, from_address: null, from_name: null },
  },
  { application: rel('applications', 'app-1') },
)

const APPLICATION = res('applications', 'app-1', application().attributes, {
  environments: {
    data: [
      { type: 'environments', id: 'env-1' },
      { type: 'environments', id: 'env-2' },
    ],
  },
})

const domain = (attributes: Record<string, unknown> = {}) =>
  res('resend_domains', 'rd-1', {
    name: 'example.com',
    region: 'us-east-1',
    status: 'verified',
    records: [],
    last_verified_at: '2026-10-01T12:00:00.000000Z',
    created_at: '2026-09-01T12:00:00.000000Z',
    ...attributes,
  })

const attachedTo = (target: typeof PRODUCTION, resend: Record<string, unknown>) =>
  one(res(target.type, target.id, { ...target.attributes, resend }, target.relationships), [
    application(),
  ])

const ROUTES = {
  ...ORGANIZATION,
  'GET /applications': many([APPLICATION], [PRODUCTION, STAGING]),
  'GET /applications/{application}': one(APPLICATION, [PRODUCTION, STAGING]),
  'GET /environments/{environment}': (request: { path: string }) =>
    request.path.endsWith('env-2')
      ? one(STAGING, [application()])
      : one(PRODUCTION, [application()]),
  'GET /resend/domains': many([domain()]),
  'GET /environments/{environment}/resend/keys': { data: [] },
  'POST /environments/{environment}/resend': attachedTo(PRODUCTION, {
    ...RESEND,
    from_address: 'team@example.com',
  }),
  'PATCH /environments/{environment}/resend': attachedTo(STAGING, {
    ...RESEND,
    from_address: 'team@example.com',
  }),
  'DELETE /environments/{environment}/resend': { status: 204 },
}

describe('resend:attach', () => {
  it('creates a sending key and sends the key name only then', async () => {
    const run = await runCloud(
      [
        'resend:attach',
        'env-1',
        '--from-address=team@example.com',
        '--from-name=Team',
        '--key-name=my-key',
      ],
      ROUTES,
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/resend')[0]?.path).toBe(
      '/environments/env-1/resend',
    )
    expect(run.to('POST /environments/{environment}/resend')[0]?.body).toEqual({
      key_strategy: 'create',
      from_address: 'team@example.com',
      from_name: 'Team',
      key_name: 'my-key',
    })
    expect(run.payload).toMatchObject({
      id: 'env-1',
      resend: {
        fromAddress: 'team@example.com',
        fromName: 'Store',
        keyName: 'laravel-cloud-env-1',
      },
    })
  })

  it('reuses a sending key and drops the key name', async () => {
    const run = await runCloud(
      [
        'resend:attach',
        'env-1',
        '--from-address=team@example.com',
        '--from-name=Team',
        '--key-name=ignored',
        '--reuse-key-id=key-1',
      ],
      ROUTES,
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/resend')[0]?.body).toEqual({
      key_strategy: 'reuse',
      from_address: 'team@example.com',
      from_name: 'Team',
      reuse_key_id: 'key-1',
    })
  })

  it('defaults the sender name to the application name', async () => {
    const run = await runCloud(
      ['resend:attach', 'env-1', '--from-address=team@example.com'],
      ROUTES,
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/resend')[0]?.body).toMatchObject({
      from_name: 'Store',
    })
  })

  it('only offers verified sending domains', async () => {
    const run = await runCloud(
      ['resend:attach', 'env-1', '--from-address=team@example.com'],
      ROUTES,
    )

    succeeded(run)
    expect(run.to('GET /resend/domains')[0]?.query.get('filter[status]')).toBe('verified')
  })

  it('requires a sender address when nobody can be asked', async () => {
    const run = await runCloud(['resend:attach', 'env-1'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--from-address')
    expect(run.to('POST /environments/{environment}/resend')).toHaveLength(0)
  })

  it('refuses to attach Resend twice', async () => {
    const run = await runCloud(
      ['resend:attach', 'env-2', '--from-address=team@example.com'],
      ROUTES,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Resend is already attached to staging')
    expect(run.to('POST /environments/{environment}/resend')).toHaveLength(0)
  })

  it('points at the integration settings when no domain is verified', async () => {
    const run = await runCloud(['resend:attach', 'env-1', '--from-address=team@example.com'], {
      ...ROUTES,
      'GET /resend/domains': many([]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('/org/laravel/settings/integrations')
    expect(run.to('POST /environments/{environment}/resend')).toHaveLength(0)
  })

  it('says so when the organization does not have Resend', async () => {
    const run = await runCloud(['resend:attach', 'env-1', '--from-address=team@example.com'], {
      ...ROUTES,
      'GET /resend/domains': { status: 404, body: { message: 'Not found.' } },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toBe('Resend is not available for this organization.')
  })

  it('warns about the variables Resend replaced and the missing package', async () => {
    const run = await runCloud(
      ['resend:attach', 'env-1', '--from-address=team@example.com'],
      ROUTES,
      {
        files: { 'composer.json': JSON.stringify({ require: { 'laravel/framework': '^12.0' } }) },
      },
    )

    succeeded(run)
    expect(run.stderr).toContain('removed from the environment variables: MAIL_MAILER')
    expect(run.stderr).toContain('composer require resend/resend-laravel')
  })

  it('warns about nothing when Resend replaced no variable and nothing is missing', async () => {
    const bare = res(
      'environments',
      'env-1',
      {
        ...PRODUCTION.attributes,
        environment_variables: [{ key: 'APP_ENV', value: 'production' }],
      },
      PRODUCTION.relationships,
    )

    const run = await runCloud(['resend:attach', 'env-1', '--from-address=team@example.com'], {
      ...ROUTES,
      'GET /environments/{environment}': one(bare, [application()]),
    })

    succeeded(run)
    expect(run.stderr).not.toContain('"warning":true')
  })

  it('asks for no package when Laravel has the bare SDK, or the app is not Laravel', async () => {
    for (const files of [
      {
        'composer.json': JSON.stringify({
          require: { 'laravel/framework': '^12.0', 'resend/resend-php': '^1.0' },
        }),
      },
      { 'composer.json': JSON.stringify({ require: { 'symfony/framework-bundle': '^7.0' } }) },
      { Gemfile: "gem 'rails'\n" },
    ]) {
      const run = await runCloud(
        ['resend:attach', 'env-1', '--from-address=team@example.com'],
        ROUTES,
        { files },
      )

      succeeded(run)
      expect(run.stderr).not.toContain('composer require')
    }
  })

  it('picks the only environment without Resend when none is given', async () => {
    const run = await runCloud(['resend:attach', '--from-address=team@example.com'], ROUTES)

    succeeded(run)
    expect(run.to('POST /environments/{environment}/resend')[0]?.path).toBe(
      '/environments/env-1/resend',
    )
  })
})

describe('resend:update', () => {
  it('changes the sender and keeps what it was not given', async () => {
    const run = await runCloud(
      ['resend:update', 'env-2', '--from-address=team@example.com'],
      ROUTES,
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}/resend')[0]?.path).toBe(
      '/environments/env-2/resend',
    )
    expect(run.to('PATCH /environments/{environment}/resend')[0]?.body).toEqual({
      from_address: 'team@example.com',
      from_name: 'Store',
    })
  })

  it('requires both halves when the API reports no sender', async () => {
    const routes = { ...ROUTES, 'GET /environments/{environment}': one(UNSET, [application()]) }

    const missing = await runCloud(
      ['resend:update', 'env-2', '--from-address=team@example.com'],
      routes,
    )

    expect(missing.exitCode).not.toBe(0)
    expect(missing.error?.message).toContain('--from-name')
    expect(missing.to('PATCH /environments/{environment}/resend')).toHaveLength(0)

    const run = await runCloud(
      ['resend:update', 'env-2', '--from-address=team@example.com', '--from-name=Team'],
      routes,
    )

    succeeded(run)
    expect(run.to('PATCH /environments/{environment}/resend')[0]?.body).toEqual({
      from_address: 'team@example.com',
      from_name: 'Team',
    })
  })

  it('refuses when Resend is not attached', async () => {
    const run = await runCloud(['resend:update', 'env-1', '--from-name=Team'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Attach it with cloud resend:attach')
    expect(run.to('PATCH /environments/{environment}/resend')).toHaveLength(0)
  })
})

describe('resend:detach', () => {
  it('requires --force when nobody can be asked', async () => {
    const run = await runCloud(['resend:detach', 'env-2'], ROUTES)

    expect(run.error).toMatchObject({ code: 'force_required' })
    expect(run.to('DELETE /environments/{environment}/resend')).toHaveLength(0)
  })

  it('refuses an environment Resend is not attached to, before detaching', async () => {
    const run = await runCloud(['resend:detach', 'env-1', '--force'], ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Resend is not attached')
    expect(run.to('DELETE /environments/{environment}/resend')).toHaveLength(0)
  })

  it('detaches from the only environment with Resend when none is given', async () => {
    const run = await runCloud(['resend:detach', '--force'], ROUTES)

    succeeded(run)
    expect(run.payload).toEqual({ message: 'Resend detached.' })
    expect(run.to('DELETE /environments/{environment}/resend')[0]?.path).toBe(
      '/environments/env-2/resend',
    )
  })
})

describe('resend:keys', () => {
  it('lists the sending keys an environment can reuse', async () => {
    const run = await runCloud(['resend:keys', 'env-1'], {
      ...ROUTES,
      'GET /environments/{environment}/resend/keys': {
        data: [{ id: 'key-1', name: 'shared-key', environment_count: 2 }],
      },
    })

    succeeded(run)
    expect(run.payload).toEqual([{ id: 'key-1', name: 'shared-key', environmentCount: 2 }])
  })
})

describe('resend:domains', () => {
  it('filters by name and status', async () => {
    const run = await runCloud(
      ['resend:domains', '--name=example.com', '--status=verified'],
      ROUTES,
    )

    succeeded(run)

    const query = run.to('GET /resend/domains')[0]?.query

    expect(query?.get('filter[name]')).toBe('example.com')
    expect(query?.get('filter[status]')).toBe('verified')
    expect(run.payload).toEqual([
      {
        id: 'rd-1',
        name: 'example.com',
        region: 'us-east-1',
        status: 'verified',
        records: [],
        lastVerifiedAt: '2026-10-01T12:00:00.000000Z',
        createdAt: '2026-09-01T12:00:00.000000Z',
      },
    ])
  })
})

describe('environment:get', () => {
  it('publishes the Resend sender', async () => {
    const run = await runCloud(['environment:get', 'env-2'], ROUTES)

    succeeded(run)
    expect(run.payload).toMatchObject({
      resend: {
        fromAddress: 'hello@example.com',
        fromName: 'Store',
        keyName: 'laravel-cloud-env-1',
      },
    })
  })

  it('publishes a sender the API reports as unset', async () => {
    const run = await runCloud(['environment:get', 'env-2'], {
      ...ROUTES,
      'GET /environments/{environment}': one(UNSET, [application()]),
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      resend: { fromAddress: null, fromName: null, keyName: 'laravel-cloud-env-1' },
    })
  })
})
