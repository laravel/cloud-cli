import { describe, expect, it } from 'vite-plus/test'
import { application, many, ORGANIZATION, organization, REGIONS, res } from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

describe('ip:addresses', () => {
  it('emits what the undocumented route serves', async () => {
    // `/ip` is in no spec; `src/api/undocumented.ts` declares it by hand so it still goes through
    // the same client, headers and error handling.
    const run = await runCloud(['ip:addresses'], {
      ...ORGANIZATION,
      'GET /ip': { 'us-east-2': { ipv4: ['3.1.2.3'], ipv6: ['2600::1'] } },
    })

    succeeded(run)
    expect(run.payload).toEqual({ 'us-east-2': { ipv4: ['3.1.2.3'], ipv6: ['2600::1'] } })
  })

  it('ends the run without reporting the ending as a failure', async () => {
    // `this.exit()` throws oclif's `ExitError`, and a command that ended itself has already said
    // what it had to. Before `catch` recognised it, this drew `EEXIT: 1` under the real message —
    // and on a `--json` run it appended an error payload naming the exit code as the problem.
    const run = await runCloud(['ip:addresses', '--region=nowhere'], {
      ...ORGANIZATION,
      'GET /ip': { 'us-east-2': { ipv4: ['3.1.2.3'], ipv6: ['2600::1'] } },
    })

    expect(run.exitCode).toBe(1)
    expect(run.error).toBeUndefined()
    expect(run.json).toEqual([[]])
  })
})

describe('dedicated-cluster:list', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['dedicated-cluster:list'], {
      ...ORGANIZATION,
      'GET /dedicated-clusters': many([
        res('clusters', 'clus-1', { name: 'private', region: 'us-east-2', status: 'running' }),
      ]),
    })

    succeeded(run)
    expect(run.payload).toEqual([
      { id: 'clus-1', name: 'private', region: 'us-east-2', status: 'running' },
    ])
  })
})

describe('edge-network:list', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['edge-network:list'], {
      ...ORGANIZATION,
      'GET /edge-networks': many([
        res('edge_networks', 'edge-1', {
          name: 'Shared',
          domain: 'laravel.cloud',
          tenancy_type: 'shared',
          status: 'available',
          created_at: '2026-01-01T00:00:00Z',
        }),
      ]),
    })

    succeeded(run)
    expect(run.payload).toEqual([
      {
        id: 'edge-1',
        name: 'Shared',
        domain: 'laravel.cloud',
        tenancyType: 'shared',
        status: 'available',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ])
  })
})

describe('an empty list', () => {
  it('succeeds and emits an empty array rather than failing to resolve', async () => {
    // An empty list is not a failed lookup. `*:list` finding nothing succeeds; `*:get` finding
    // nothing does not.
    const run = await runCloud(['cache:list'], { ...ORGANIZATION, 'GET /caches': many([]) })

    succeeded(run)
    expect(run.payload).toEqual([])
  })
})

describe('--fields', () => {
  it('matches across an array and ignores a field it does not know', async () => {
    const run = await runCloud(['application:list', '--fields=name,nonsense'], {
      ...ORGANIZATION,
      'GET /applications': many([application(), application({ name: 'Blog' })], [organization()]),
    })

    succeeded(run)
    expect(run.payload).toEqual([{ name: 'Store' }, { name: 'Blog' }])
  })

  it('emits {} when a filter matches nothing', async () => {
    // It emitted `[]` until nib took over `--fields`, a leftover of PHP's one array type.
    const run = await runCloud(['application:get', 'app-1', '--fields=nonsense'], {
      ...ORGANIZATION,
      'GET /applications/{application}': { data: application(), included: [organization()] },
      'GET /applications': many([application()], [organization()]),
    })

    succeeded(run)
    expect(run.payload).toEqual({})
  })
})

describe('a token the API rejects', () => {
  it('reports the failure rather than an empty resource', async () => {
    const run = await runCloud(['cache:list'], {
      ...ORGANIZATION,
      'GET /caches': { status: 401, body: { message: 'Unauthenticated.' } },
    })

    // `LARAVEL_CLOUD_TOKEN` skips the stored-token ladder, so this 401 comes from the command's
    // own request. It exited 1 with `command_failed` while the README promises 4.
    expect(run.exitCode).toBe(4)
    expect(run.error?.code).toBe('auth_required')
  })

  it('does not follow a redirect to the web app and call it success', async () => {
    // Following a 302 turns a meaningful redirect into a 200 carrying a login page.
    const run = await runCloud(['cache:list'], {
      ...ORGANIZATION,
      'GET /caches': { status: 302, headers: { location: 'https://cloud.laravel.com/login' } },
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('redirected')
  })
})

describe('usage', () => {
  it('emits the contract shape', async () => {
    const run = await runCloud(['usage'], {
      ...ORGANIZATION,
      'GET /applications': many([application()], [organization()]),
      'GET /usage': {
        data: {
          summary: { current_spend_cents: 0 },
          resources: {},
          addons: {},
          application_totals: {},
          environment_usage: {},
        },
        meta: { periods: [] },
      },
    })

    succeeded(run)
    expect(run.payload).toMatchObject({ currency: 'USD', currentSpendCents: 0 })
  })
})

describe('repo:config', () => {
  it('writes the organization and application into the checkout’s own config', async () => {
    // It emits no JSON — the file is the outcome — so the assertion is the file. The run happens
    // in a throwaway directory, which is why this cannot land in the repo.
    const run = await runCloud(
      ['repo:config', 'app-1'],
      {
        ...ORGANIZATION,
        'GET /applications': many([application()], [organization()]),
        'GET /applications/{application}': { data: application(), included: [organization()] },
      },
      { git: true },
    )

    succeeded(run)
    expect(run.written('.cloud/config.json')).toEqual({
      organization_id: 'org-1',
      application_id: 'app-1',
    })
  })
})

describe('auth:token --list', () => {
  it('masks each token, keeps a four-character suffix, and names its organization', async () => {
    // Stored tokens share a prefix, so labelling the picker with the raw value tells nobody which
    // is which. The suffix is what keeps two of them distinguishable while still masked.
    const run = await runCloud(['auth:token', '--list'], ORGANIZATION, {
      tokens: ['cloud-token-aaaa', 'cloud-token-bbbb'],
    })

    succeeded(run)
    expect(run.payload).toMatchObject([
      { token: '*****aaaa', organization: 'Laravel' },
      { token: '*****bbbb', organization: 'Laravel' },
    ])
  })

  it('leaves the organization blank for a token the API rejects, rather than failing outright', async () => {
    // The dead token is exactly the one you were trying to find.
    const run = await runCloud(
      ['auth:token', '--list'],
      { 'GET /meta/organization': { status: 401, body: { message: 'Unauthenticated.' } } },
      { tokens: ['cloud-token-aaaa'] },
    )

    succeeded(run)
    expect(run.payload).toMatchObject([{ token: '*****aaaa', organization: '' }])
  })
})

describe('a usage error', () => {
  // `package.json` says parse failures exit 2; `catch` used to drop that and exit 1.
  it('exits 2 with invalid_usage for a flag that does not exist', async () => {
    const run = await runCloud(['cache:list', '--bogus'], ORGANIZATION)

    expect(run.exitCode).toBe(2)
    expect(run.error?.code).toBe('invalid_usage')
    expect(run.requests).toHaveLength(0)
  })
})

describe('region:list', () => {
  it('emits each region under the name every --region flag takes', async () => {
    const run = await runCloud(['region:list'], { ...ORGANIZATION, ...REGIONS })

    succeeded(run)
    expect(run.payload).toEqual([
      { region: 'us-east-2', label: 'US East (Ohio)' },
      { region: 'eu-west-1', label: 'Europe (Ireland)' },
    ])
  })
})
