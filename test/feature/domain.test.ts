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
    // An object keyed by stage, read from `DnsRecordSet` in the Cloud application: `ssl` is an
    // array, the rest are a single record or null. The fixture used to be a bare array, which
    // agreed with our reader and with nothing else.
    dns_records: {
      ssl: [{ type: 'CNAME', name: 'store', value: 'cname.laravel.cloud' }],
      origin: { type: 'A', name: 'store', value: '1.2.3.4' },
      origin_cname: null,
      pre_verification: null,
      dcv: null,
    },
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
      hostnameStatus: 'active',
      stage: 'origin',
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
  it('sends the body the API takes', async () => {
    const run = await runCloud(
      [
        'domain:create',
        'env-1',
        '--name=store.example.com',
        '--verification-method=pre_verification',
        '--www-redirect=false',
        '--wildcard-enabled=false',
      ],
      {
        ...ORGANIZATION,
        ...READ,
        'POST /environments/{environment}/domains': one(DOMAIN, [environment()]),
      },
    )

    succeeded(run)
    expect(run.to('POST /environments/{environment}/domains')[0]?.body).toMatchObject({
      name: 'store.example.com',
    })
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
