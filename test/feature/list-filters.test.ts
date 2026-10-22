import { describe, expect, it } from 'vite-plus/test'
import {
  application,
  environment,
  many,
  one,
  ORGANIZATION,
  organization,
} from '../helpers/fixtures.js'
import { runCloud, succeeded } from '../helpers/run-cloud.js'

const ROUTES = {
  ...ORGANIZATION,
  'GET /applications': many([application()], [organization()]),
  'GET /applications/{application}': one(application(), [organization()]),
  'GET /applications/{application}/environments': many([environment()], [application()]),
  'GET /environments/{environment}': one(environment(), [application()]),
  'GET /environments/{environment}/deployments': many([]),
  'GET /environments/{environment}/commands': many([]),
  'GET /environments/{environment}/domains': many([]),
  'GET /websocket-servers': many([]),
  'GET /secrets': many([]),
  'GET /buckets': many([]),
}

const filtersOf = (query: URLSearchParams | undefined): Record<string, string> =>
  Object.fromEntries(
    [...(query?.entries() ?? [])].filter(([key]) => key.startsWith('filter[') || key === 'sort'),
  )

describe('list filters', () => {
  it.each([
    {
      args: ['application:list', '--name=shop', '--region=us-east-1', '--slug=shop'],
      route: 'GET /applications',
      sent: { 'filter[name]': 'shop', 'filter[region]': 'us-east-1', 'filter[slug]': 'shop' },
    },
    {
      args: [
        'deployment:list',
        'env-1',
        '--status=deployment.succeeded',
        '--branch=main',
        '--commit=abc123',
      ],
      route: 'GET /environments/{environment}/deployments',
      sent: {
        'filter[status]': 'deployment.succeeded',
        'filter[branch_name]': 'main',
        'filter[commit_hash]': 'abc123',
      },
    },
    {
      args: ['command:list', 'env-1', '--status=command.failure', '--command=php artisan migrate'],
      route: 'GET /environments/{environment}/commands',
      sent: { 'filter[status]': 'command.failure', 'filter[command]': 'php artisan migrate' },
    },
    {
      args: [
        'domain:list',
        'env-1',
        '--name=example.com',
        '--hostname-status=verified',
        '--ssl-status=pending',
        '--origin-status=failed',
      ],
      route: 'GET /environments/{environment}/domains',
      sent: {
        'filter[name]': 'example.com',
        'filter[hostname_status]': 'verified',
        'filter[ssl_status]': 'pending',
        'filter[origin_status]': 'failed',
      },
    },
    {
      args: ['websocket-cluster:list', '--type=reverb', '--region=us-east-2', '--status=available'],
      route: 'GET /websocket-servers',
      sent: {
        'filter[type]': 'reverb',
        'filter[region]': 'us-east-2',
        'filter[status]': 'available',
      },
    },
    {
      args: ['secret:list', '--key=STRIPE_SECRET', '--sort=-created_at'],
      route: 'GET /secrets',
      sent: { 'filter[key]': 'STRIPE_SECRET', sort: '-created_at' },
    },
    {
      args: ['bucket:list', '--type=cloudflare_r2', '--visibility=public'],
      route: 'GET /buckets',
      sent: { 'filter[type]': 'cloudflare_r2', 'filter[visibility]': 'public' },
    },
  ])('$args.0 sends its filters', async ({ args, route, sent }) => {
    const run = await runCloud(args, ROUTES)

    succeeded(run)
    expect(filtersOf(run.to(route)[0]?.query)).toEqual(sent)
  })

  it('sends no filter for a blank value', async () => {
    const run = await runCloud(['application:list', '--name='], ROUTES)

    succeeded(run)
    expect(filtersOf(run.to('GET /applications')[0]?.query)).toEqual({})
  })

  it.each([
    [['deployment:list', 'env-1', '--status=done'], 'GET /environments/{environment}/deployments'],
    [['domain:list', 'env-1', '--ssl-status=active'], 'GET /environments/{environment}/domains'],
    [['websocket-cluster:list', '--type=pusher'], 'GET /websocket-servers'],
    [['secret:list', '--sort=name'], 'GET /secrets'],
    [['bucket:list', '--visibility=secret'], 'GET /buckets'],
    [['application:list', '--region=mars-1'], 'GET /applications'],
  ])('%j refuses an unknown value before listing', async (args, route) => {
    const run = await runCloud(args, ROUTES)

    expect(run.exitCode).not.toBe(0)
    expect(run.error).toMatchObject({ message: expect.stringContaining('Use one of') })
    expect(run.to(route)).toHaveLength(0)
  })
})
