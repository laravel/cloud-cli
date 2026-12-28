import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  many,
  one,
  ORGANIZATION,
  organization,
  REGIONS,
  res,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'
import type { RecordedRequest } from '../helpers/stub-api.js'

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

  it('narrows to the regions a --region prefix names, whatever its case', async () => {
    const run = await runCloud(['ip:addresses', '--region=US-east'], {
      ...ORGANIZATION,
      'GET /ip': {
        'us-east-2': { ipv4: ['3.1.2.3'], ipv6: [] },
        'eu-west-1': { ipv4: ['3.4.5.6'], ipv6: [] },
      },
    })

    succeeded(run)
    expect(run.payload).toEqual({ 'us-east-2': { ipv4: ['3.1.2.3'], ipv6: [] } })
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
        res('clusters', 'clus-1', {
          name: 'private',
          region: 'us-east-2',
          type: 'applications',
          tenancy_type: 'dedicated',
          status: 'active',
          created_at: '2026-01-01T00:00:00Z',
        }),
      ]),
    })

    succeeded(run)
    expect(run.payload).toEqual([
      {
        id: 'clus-1',
        name: 'private',
        region: 'us-east-2',
        type: 'applications',
        tenancyType: 'dedicated',
        status: 'active',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ])
  })

  it('passes its filters to the API', async () => {
    const run = await runCloud(
      ['dedicated-cluster:list', '--region=us-east-2', '--type=applications', '--status=active'],
      { ...ORGANIZATION, 'GET /dedicated-clusters': many([]) },
    )

    succeeded(run)

    const query = run.to('GET /dedicated-clusters')[0]?.query

    expect(query?.get('filter[region]')).toBe('us-east-2')
    expect(query?.get('filter[type]')).toBe('applications')
    expect(query?.get('filter[status]')).toBe('active')
  })

  it('filters by a cluster being decommissioned', async () => {
    // `decommissioning` joined `ClusterStatus` after the flag was written; the flag's closed set
    // comes from the spec, so without the refresh it was refused locally.
    const run = await runCloud(['dedicated-cluster:list', '--status=decommissioning'], {
      ...ORGANIZATION,
      'GET /dedicated-clusters': many([
        res('clusters', 'clus-1', {
          name: 'private',
          region: 'us-east-2',
          type: 'applications',
          tenancy_type: 'dedicated',
          status: 'decommissioning',
          created_at: '2026-01-01T00:00:00Z',
        }),
      ]),
    })

    succeeded(run)
    expect(run.to('GET /dedicated-clusters')[0]?.query.get('filter[status]')).toBe(
      'decommissioning',
    )
    expect(run.payload).toEqual([expect.objectContaining({ status: 'decommissioning' })])
  })

  it('filters by a Postgres database cluster', async () => {
    // `postgres-databases` joined `ClusterType` after the flag was written; the flag's closed set
    // comes from the spec, so without the refresh it was refused locally.
    const run = await runCloud(['dedicated-cluster:list', '--type=postgres-databases'], {
      ...ORGANIZATION,
      'GET /dedicated-clusters': many([
        res('clusters', 'clus-1', {
          name: 'private-pg',
          region: 'us-east-2',
          type: 'postgres-databases',
          tenancy_type: 'dedicated',
          status: 'active',
          created_at: '2026-01-01T00:00:00Z',
        }),
      ]),
    })

    succeeded(run)
    expect(run.to('GET /dedicated-clusters')[0]?.query.get('filter[type]')).toBe(
      'postgres-databases',
    )
    expect(run.payload).toEqual([expect.objectContaining({ type: 'postgres-databases' })])
  })

  it('refuses a status the API does not have before asking it', async () => {
    const run = await runCloud(['dedicated-cluster:list', '--status=running'], {
      ...ORGANIZATION,
      'GET /dedicated-clusters': many([]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('--status')
    expect(run.to('GET /dedicated-clusters')).toHaveLength(0)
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
    // It emitted `[]` until Baton took over `--fields`, a leftover of PHP's one array type.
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

  it('points at the variable when the token came from it', async () => {
    const run = await runCloud(['cache:list'], {
      ...ORGANIZATION,
      'GET /caches': { status: 401, body: { message: 'Invalid API token' } },
    })

    expect(run.error?.message).toBe(
      'Laravel Cloud rejected your API token (Invalid API token). Check the token in LARAVEL_CLOUD_TOKEN, or unset it to use your stored tokens.',
    )
  })

  it('points at signing in again when the token was stored', async () => {
    const run = await runCloud(
      ['cache:list'],
      { ...ORGANIZATION, 'GET /caches': { status: 401, body: { message: 'Invalid API token' } } },
      { tokens: ['cloud-token-aaaa'] },
    )

    expect(run.exitCode).toBe(4)
    expect(run.error?.message).toContain('rejected your API token (Invalid API token)')
    expect(run.error?.message).toContain('cloud auth')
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

  it('asks for a named period by its offset', async () => {
    const run = await runCloud(['usage', '--period=previous'], {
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
    expect(run.to('GET /usage')[0]?.query.get('period')).toBe('1')
  })

  it('refuses a period it does not know, before asking', async () => {
    const run = await runCloud(['usage', '--period=last-year'], {
      ...ORGANIZATION,
      'GET /applications': many([application()], [organization()]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain("Invalid --period value 'last-year'")
    expect(run.to('GET /usage')).toEqual([])
  })

  it('reads each database cost line as the API nests it', async () => {
    const metric = (cents: number, units: number, unitLabel: string) => ({
      cents,
      units,
      unit_label: unitLabel,
      breakdown: [],
      info: null,
      label: null,
    })

    const run = await runCloud(['usage'], {
      ...ORGANIZATION,
      'GET /applications': many([application()], [organization()]),
      'GET /usage': {
        data: {
          summary: { current_spend_cents: 5540 },
          resources: {
            databases: [
              {
                name: 'Laravel Serverless Postgres 17',
                identifier: 'db-1',
                type: 'neon_serverless_postgres',
                storage: metric(1500, 12.5, 'GB'),
                compute: metric(2000, 3.2, 'CU'),
                data_transfer: metric(90, 6, 'GB'),
                backup: metric(500, 4, 'GB'),
                total_cents: 4090,
              },
              {
                name: 'AWS RDS MySQL 8.0',
                identifier: 'db-2',
                type: 'aws_rds_mysql',
                storage: metric(250, 20, 'GB'),
                compute: metric(1200, 720, 'CU'),
                data_transfer: null,
                backup: null,
                total_cents: 1450,
              },
            ],
          },
          addons: {},
          application_totals: {},
          environment_usage: {},
        },
        meta: { periods: [] },
      },
    })

    succeeded(run)
    expect(run.payload).toMatchObject({
      databases: [
        {
          identifier: 'db-1',
          storage: { cents: 1500, units: 12.5, unitLabel: 'GB' },
          compute: { cents: 2000, units: 3.2, unitLabel: 'CU' },
          dataTransfer: { cents: 90, units: 6, unitLabel: 'GB' },
          backup: { cents: 500, units: 4, unitLabel: 'GB' },
          totalCents: 4090,
        },
        { identifier: 'db-2', dataTransfer: null, backup: null, totalCents: 1450 },
      ],
    })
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

  it('refuses an application it cannot find, and writes nothing', async () => {
    const run = await runCloud(
      ['repo:config', 'app-nope'],
      {
        ...ORGANIZATION,
        'GET /applications': many([application()], [organization()]),
        'GET /applications/{application}': { data: application(), included: [organization()] },
      },
      { git: true },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unable to resolve application [app-nope]')
    expect(run.text('.cloud/config.json')).toBeNull()
  })

  it('refuses outside a Git repository, before connecting', async () => {
    const run = await runCloud(['repo:config', 'app-1'], {
      ...ORGANIZATION,
      'GET /applications': many([application()], [organization()]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('not a Git repository')
    expect(run.requests).toEqual([])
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

  it('names each token by the organization that token belongs to', async () => {
    // Each token asks on its own behalf; asking with any other credential labels them all alike.
    const run = await runCloud(
      ['auth:token', '--list'],
      {
        'GET /meta/organization': (request: RecordedRequest) =>
          request.headers.authorization === 'Bearer cloud-token-bbbb'
            ? one(organization({ name: 'Acme' }))
            : request.headers.authorization === 'Bearer cloud-token-aaaa'
              ? one(organization())
              : { status: 401, body: { message: 'Unauthenticated.' } },
      },
      { tokens: ['cloud-token-aaaa', 'cloud-token-bbbb'] },
    )

    succeeded(run)
    expect(run.payload).toMatchObject([
      { token: '*****aaaa', organization: 'Laravel' },
      { token: '*****bbbb', organization: 'Acme' },
    ])
  })

  it('lists the LARAVEL_CLOUD_TOKEN variable, which outranks the file', async () => {
    // No `tokens`, so the harness sets the variable and stores nothing.
    const run = await runCloud(['auth:token', '--list'], ORGANIZATION)

    succeeded(run)
    expect(run.payload).toEqual([
      { token: '*****oken', organization: 'Laravel', source: 'LARAVEL_CLOUD_TOKEN' },
    ])
  })

  it('refuses when there is no token anywhere, before asking about any', async () => {
    const run = await runCloud(['auth:token', '--list'], ORGANIZATION, { tokens: [] })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('No API tokens found')
    expect(run.requests).toEqual([])
  })

  it('shows the whole token with --show-sensitive', async () => {
    const run = await runCloud(['auth:token', '--list', '--show-sensitive'], ORGANIZATION, {
      tokens: ['cloud-token-aaaa'],
    })

    succeeded(run)
    expect(run.payload).toMatchObject([{ token: 'cloud-token-aaaa', organization: 'Laravel' }])
  })
})

describe('auth:token --add and --remove', () => {
  // The token store is part of the contract, so what these leave in it is what is pinned.
  it('adds a given token beside the ones already saved', async () => {
    const run = await runCloud(['auth:token', '--add', '--token=cloud-token-bbbb'], ORGANIZATION, {
      tokens: ['cloud-token-aaaa'],
    })

    succeeded(run)
    expect(run.config()).toMatchObject({ api_tokens: ['cloud-token-aaaa', 'cloud-token-bbbb'] })
    expect(run.payload).toEqual({ message: expect.stringMatching(/^API token saved to /) })
    expect(run.stderr).not.toContain('"warning":true')
  })

  it('warns on stderr when LARAVEL_CLOUD_TOKEN outranks the token it saved', async () => {
    // No `tokens`, so the harness sets the variable, as a CI job with it exported would.
    const run = await runCloud(['auth:token', '--add', '--token=cloud-token-bbbb'], ORGANIZATION)

    succeeded(run)
    expect(run.config()).toMatchObject({ api_tokens: ['cloud-token-bbbb'] })
    expect(run.payload).toEqual({ message: expect.stringMatching(/^API token saved to /) })
    expect(run.stderr).toContain('"warning":true')
    expect(run.stderr).toContain('LARAVEL_CLOUD_TOKEN is set in your environment')
  })

  it('reads a piped token, trimmed', async () => {
    const run = await runCloud(['auth:token', '--add'], ORGANIZATION, {
      tokens: [],
      stdin: '  cloud-token-cccc\n',
    })

    succeeded(run)
    expect(run.config()).toMatchObject({ api_tokens: ['cloud-token-cccc'] })
  })

  it('waits for a slow writer when told the token is coming on STDIN', async () => {
    const run = await runCloud(['auth:token', '--add', '--token-stdin'], ORGANIZATION, {
      tokens: [],
      stdin: 'cloud-token-dddd\n',
      stdinAfter: 2500,
    })

    succeeded(run)
    expect(run.config()).toMatchObject({ api_tokens: ['cloud-token-dddd'] })
    expect(run.payload).toEqual({ message: expect.stringMatching(/^API token saved to /) })
  }, 10_000)

  it('refuses --token-stdin when nothing was piped, before saving anything', async () => {
    const run = await runCloud(['auth:token', '--add', '--token-stdin'], ORGANIZATION, {
      tokens: [],
      stdin: '',
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ code: 'validation_failed' })
    expect(run.config()).toMatchObject({ api_tokens: [] })
  })

  it('refuses --token-stdin beside --list, which reads no token', async () => {
    const run = await runCloud(['auth:token', '--list', '--token-stdin'], ORGANIZATION, {
      tokens: ['cloud-token-aaaa'],
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.to('GET /meta/organization')).toHaveLength(0)
  })

  it('does not save a token twice', async () => {
    const run = await runCloud(['auth:token', '--add', '--token=cloud-token-aaaa'], ORGANIZATION, {
      tokens: ['cloud-token-aaaa'],
    })

    succeeded(run)
    expect(run.config()).toMatchObject({ api_tokens: ['cloud-token-aaaa'] })
    expect(run.payload).toEqual({ message: expect.stringMatching(/^API token already saved in /) })
  })

  it('refuses headless with no token given or piped', async () => {
    const run = await runCloud(['auth:token', '--add'], ORGANIZATION, { tokens: [] })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('No API token given')
    expect(run.config()).toMatchObject({ api_tokens: [] })
  })

  it('removes only the named token', async () => {
    const run = await runCloud(
      ['auth:token', '--remove', '--token=cloud-token-aaaa'],
      ORGANIZATION,
      { tokens: ['cloud-token-aaaa', 'cloud-token-bbbb'] },
    )

    succeeded(run)
    expect(run.config()).toMatchObject({ api_tokens: ['cloud-token-bbbb'] })
    expect(run.payload).toEqual({ message: 'API token removed' })
  })

  it('refuses a blank token rather than saving it', async () => {
    const run = await runCloud(['auth:token', '--add', '--token=   '], ORGANIZATION, {
      tokens: [],
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('No API token given')
    expect(run.config()).toEqual({ api_tokens: [] })
  })

  it('refuses headless to remove with no token named, and keeps them all', async () => {
    const run = await runCloud(['auth:token', '--remove'], ORGANIZATION, {
      tokens: ['cloud-token-aaaa'],
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('No API token given')
    expect(run.config()).toEqual({ api_tokens: ['cloud-token-aaaa'] })
  })

  it('refuses to remove when nothing is saved', async () => {
    const run = await runCloud(
      ['auth:token', '--remove', '--token=cloud-token-aaaa'],
      ORGANIZATION,
      {
        tokens: [],
      },
    )

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('No API tokens to remove')
  })

  it('refuses to remove a token that is not saved, and keeps the rest', async () => {
    const run = await runCloud(['auth:token', '--remove', '--token=nope'], ORGANIZATION, {
      tokens: ['cloud-token-aaaa'],
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Provided API token is not saved')
    expect(run.config()).toMatchObject({ api_tokens: ['cloud-token-aaaa'] })
  })

  it('refuses headless with no action', async () => {
    const run = await runCloud(['auth:token'], ORGANIZATION, { tokens: ['cloud-token-aaaa'] })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Choose an action')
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

describe('--organization', () => {
  // Each stored token belongs to one organization, and the API answers as whichever sent it.
  const OWNERS: Record<string, ReturnType<typeof organization>> = {
    'Bearer cloud-token-aaaa': organization(),
    'Bearer cloud-token-bbbb': organization({ name: 'Personal', slug: 'personal' }),
  }

  const routes = {
    'GET /meta/organization': (request: RecordedRequest) => {
      const owner = OWNERS[request.headers.authorization ?? '']

      return owner === undefined
        ? { status: 401, body: { message: 'Unauthenticated.' } }
        : one(owner)
    },
    'GET /caches': many([]),
  }

  const tokens = ['cloud-token-aaaa', 'cloud-token-bbbb']

  it('runs headless as the named organization when several tokens are stored', async () => {
    const run = await runCloud(['cache:list', '--organization=personal'], routes, { tokens })

    succeeded(run)
    expect(run.payload).toEqual([])
    expect(run.to('GET /caches').map((request) => request.headers.authorization)).toEqual([
      'Bearer cloud-token-bbbb',
    ])
  })

  it('points at the flag when several tokens are stored and none is named', async () => {
    const run = await runCloud(['cache:list'], routes, { tokens })

    expect(run.exitCode).toBe(4)
    expect(run.error?.message).toContain('Pass --organization=<id|name|slug>')
    expect(run.to('GET /caches')).toEqual([])
  })

  it('refuses an organization no stored token belongs to', async () => {
    const run = await runCloud(['cache:list', '--organization=acme'], routes, { tokens })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain(
      'Unable to resolve organization [acme]. Available organizations: Laravel, Personal.',
    )
    expect(run.to('GET /caches')).toEqual([])
  })

  it('refuses a mismatch with only one token stored, rather than running as it', async () => {
    const run = await runCloud(['cache:list', '--organization=personal'], routes, {
      tokens: ['cloud-token-aaaa'],
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('Unable to resolve organization [personal]')
    expect(run.to('GET /caches')).toEqual([])
  })

  it('refuses a mismatch with the token in the environment', async () => {
    const run = await runCloud(['cache:list', '--organization=personal'], {
      ...ORGANIZATION,
      'GET /caches': many([]),
    })

    expect(run.exitCode).not.toBe(0)
    expect(run.error?.message).toContain('belongs to [Laravel], not [personal]')
    expect(run.to('GET /caches')).toEqual([])
  })
})
