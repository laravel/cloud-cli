import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
  rel,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const DOMAIN = res(
  'domains',
  'domain-1',
  {
    name: 'store.example.com',
    type: 'custom',
    hostname_status: 'active',
    ssl_status: 'active',
    origin_status: 'active',
    stage: 'origin',
    redirect: null,
    // An object keyed by stage: `ssl` is an
    // array, the rest are a single record or null. The fixture used to be a bare array, which
    // agreed with our reader and with nothing else.
    dns_records: {
      ssl: [{ type: 'CNAME', name: 'store', value: 'cname.laravel.cloud' }],
      origin: { type: 'A', name: 'store', value: '1.2.3.4' },
      origin_cname: null,
      pre_verification: null,
      dcv: null,
    },
    cloudflare_strategy: 'dns_proxy',
    downtime: false,
    wildcard_enabled: true,
    action_required: 'add_txt_records',
    last_verified_at: '2026-01-02T03:04:05.000000Z',
    created_at: '2026-01-01T00:00:00.000000Z',
  },
  { environment: rel('environments', 'env-1') },
)

const READ = {
  'GET /applications': many([application()], [organization()]),
  'GET /applications/{application}': one(application(), [organization()]),
  'GET /applications/{application}/environments': many([environment()], [application()]),
  'GET /environments/{environment}': one(environment(), [application()]),
  'GET /environments/{environment}/domains': many([DOMAIN], [environment()]),
  'GET /domains/{domain}': one(DOMAIN, [environment()]),
}

describe('domain:get and :list', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['domain:get', 'domain-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject({
      id: 'domain-1',
      name: 'store.example.com',
      type: 'custom',
      hostnameStatus: 'active',
      sslStatus: 'active',
      originStatus: 'active',
      stage: 'origin',
      cloudflareStrategy: 'dns_proxy',
      downtime: false,
      wildcardEnabled: true,
      actionRequired: 'add_txt_records',
      lastVerifiedAt: '2026-01-02T03:04:05.000000Z',
      createdAt: '2026-01-01T00:00:00.000000Z',
      environmentId: 'env-1',
      dnsRecords: {
        ssl: [{ type: 'CNAME', name: 'store', value: 'cname.laravel.cloud' }],
        origin: { type: 'A', name: 'store', value: '1.2.3.4' },
        origin_cname: null,
        pre_verification: null,
        dcv: null,
      },
    })
  })

  it('resolves an id without stopping to ask which environment it is in', async () => {
    // `domain:update` ended on "Multiple environments found" because the id path resolved a parent
    // the request does not take. Only a database needs its parent to find it by id.
    const run = await runCloud(['domain:get', 'domain-1'], { ...ORGANIZATION, ...READ })

    expect(run.to('GET /environments/{environment}/domains')).toHaveLength(0)
  })
})

describe('domain:create', () => {
  const CREATE = {
    ...ORGANIZATION,
    ...READ,
    'POST /environments/{environment}/domains': one(DOMAIN, [environment()]),
  }

  it('sends the body the API takes', async () => {
    const run = await runCloud(
      [
        'domain:create',
        'env-1',
        '--name=store.example.com',
        '--verification-method=pre_verification',
        '--www-redirect=root_to_www',
        '--wildcard-enabled=false',
        '--cloudflare-strategy=dns',
        '--allow-downtime=false',
      ],
      CREATE,
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/domains')[0]?.body).toEqual({
      name: 'store.example.com',
      www_redirect: 'root_to_www',
      wildcard_enabled: false,
      cloudflare_strategy: 'dns',
      allow_downtime: false,
      verification_method: 'pre_verification',
    })
  })

  it('leaves the Cloudflare strategy and downtime to the API headlessly', async () => {
    const run = await runCloud(['domain:create', 'env-1', '--name=store.example.com'], CREATE)

    succeeded(run)
    expect(run.to('POST /environments/{environment}/domains')[0]?.body).toEqual({
      name: 'store.example.com',
      www_redirect: 'www_to_root',
      wildcard_enabled: false,
    })
  })

  it('sends no redirect for none', async () => {
    const run = await runCloud(
      ['domain:create', 'env-1', '--name=store.example.com', '--www-redirect=none'],
      CREATE,
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/domains')[0]?.body).not.toHaveProperty(
      'www_redirect',
    )
  })

  it('refuses an unknown redirect before sending anything', async () => {
    const run = await runCloud(
      ['domain:create', 'env-1', '--name=store.example.com', '--www-redirect=sideways'],
      CREATE,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('POST /environments/{environment}/domains')).toHaveLength(0)
  })
})

describe('domain:update', () => {
  it('sends only the verification method', async () => {
    const run = await runCloud(
      ['domain:update', 'domain-1', '--verification-method=real_time', '--force'],
      {
        ...ORGANIZATION,
        ...READ,
        'PATCH /domains/{domain}': one(DOMAIN, [environment()]),
      },
    )

    succeeded(run)
    expect(run.to('PATCH /domains/{domain}')[0]?.body).toEqual({ verification_method: 'real_time' })
  })

  const UPDATE = {
    ...ORGANIZATION,
    ...READ,
    'PATCH /domains/{domain}': one(DOMAIN, [environment()]),
  }

  it('sends the www redirect and wildcard without a verification method', async () => {
    const run = await runCloud(
      [
        'domain:update',
        'domain-1',
        '--www-redirect=root_to_www',
        '--wildcard-enabled=false',
        '--force',
      ],
      UPDATE,
    )

    succeeded(run)
    expect(run.to('PATCH /domains/{domain}')[0]?.body).toEqual({
      www_redirect: 'root_to_www',
      wildcard_enabled: false,
    })
  })

  it('sends null to remove the www subdomain', async () => {
    const run = await runCloud(
      ['domain:update', 'domain-1', '--www-redirect=none', '--force'],
      UPDATE,
    )

    succeeded(run)
    expect(run.to('PATCH /domains/{domain}')[0]?.body).toEqual({ www_redirect: null })
  })

  it('refuses an unknown redirect before sending anything', async () => {
    const run = await runCloud(
      ['domain:update', 'domain-1', '--www-redirect=sideways', '--force'],
      UPDATE,
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.to('PATCH /domains/{domain}')).toHaveLength(0)
  })
})

describe('domain:verify', () => {
  it('posts to the verify endpoint', async () => {
    const run = await runCloud(['domain:verify', 'domain-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /domains/{domain}/verify': one(DOMAIN, [environment()]),
    })

    succeeded(run)
    expect(run.to('POST /domains/{domain}/verify')).toHaveLength(1)
  })

  it("exits 1 with the API's reason when it will not verify it yet", async () => {
    const run = await runCloud(['domain:verify', 'domain-1'], {
      ...ORGANIZATION,
      ...READ,
      'POST /domains/{domain}/verify': {
        status: 422,
        body: { message: 'The DNS records are not ready.', errors: {} },
      },
    })

    expect(run.exitCode).toBe(1)
    expect(run.error).toMatchObject({
      message: expect.stringContaining('The DNS records are not ready.') as unknown,
    })
  })
})

describe('domain:delete', () => {
  it('deletes once --force is given', async () => {
    const run = await runCloud(['domain:delete', 'domain-1', '--force'], {
      ...ORGANIZATION,
      ...READ,
      'DELETE /domains/{domain}': { status: 204 },
    })

    succeeded(run)
    expect(run.to('DELETE /domains/{domain}')).toHaveLength(1)
  })
})

describe('domain:list', () => {
  it('lists an environment’s domains', async () => {
    const run = await runCloud(['domain:list', 'env-1'], { ...ORGANIZATION, ...READ })

    succeeded(run)
    expect(run.payload).toMatchObject([{ id: 'domain-1', name: 'store.example.com' }])
  })
})
