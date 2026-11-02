import type { RecordedRequest, StubRoutes } from './stub-api.js'

/**
 * JSON:API shapes, built rather than transcribed.
 *
 * Every hand-written fixture in this repo has at some point agreed with the code and disagreed
 * with the API — the database preset sizes twice. These stay honest by being thin: a resource is
 * `{id, type, attributes, relationships}` and nothing here invents a field name. What a fixture
 * asserts is the *mapping*, so an attribute key spelled wrong shows up as a missing value rather
 * than as a passing test.
 *
 * **A relationship is only present when it was asked for.** A resource fetched without
 * `?include=` carries no `relationships` key at all. Pass them explicitly, the way the API would.
 */

export type Resource = {
  id: string
  type: string
  attributes?: Record<string, unknown>
  relationships?: Record<string, unknown>
}

export const res = (
  type: string,
  id: string,
  attributes: Record<string, unknown> = {},
  relationships: Record<string, unknown> = {},
): Resource => ({
  id,
  type,
  attributes,
  ...(Object.keys(relationships).length === 0 ? {} : { relationships }),
})

export const one = (data: Resource, included?: readonly Resource[]) => ({
  data,
  ...(included === undefined ? {} : { included }),
})

export const many = (data: readonly Resource[], included?: readonly Resource[]) => ({
  data,
  ...(included === undefined ? {} : { included }),
})

/** A to-one relationship, which is how every `*Id` on a model is populated. */
export const rel = (type: string, id: string) => ({ data: { type, id } })

/** A to-many relationship. */
export const rels = (type: string, ids: readonly string[]) => ({
  data: ids.map((id) => ({ type, id })),
})

export const organization = (attributes: Record<string, unknown> = {}): Resource =>
  res('organizations', 'org-1', { name: 'Laravel', slug: 'laravel', ...attributes })

/**
 * Resolving the token asks who the organization is, and several commands announce it. Spread this
 * into a route table rather than repeating it — a missing one fails the command outright, which
 * reads as a bug in the command.
 */
export const ORGANIZATION: StubRoutes = {
  'GET /meta/organization': one(organization()),
}

export const application = (attributes: Record<string, unknown> = {}): Resource =>
  res('applications', 'app-1', {
    name: 'Store',
    slug: 'store',
    region: 'us-east-2',
    created_at: '2026-01-02T03:04:05.000000Z',
    ...attributes,
  })

export const environment = (attributes: Record<string, unknown> = {}): Resource =>
  res('environments', 'env-1', {
    name: 'production',
    slug: 'production',
    status: 'running',
    vanity_domain: 'store-production.laravel.cloud',
    php_major_version: '8.4',
    created_at: '2026-01-02T03:04:05.000000Z',
    ...attributes,
  })

/** `/meta/regions`, which several creates fetch whether or not `--region` answered the prompt. */
export const REGIONS: StubRoutes = {
  'GET /meta/regions': {
    data: [
      { region: 'us-east-2', label: 'US East (Ohio)', flag: '🇺🇸' },
      { region: 'eu-west-1', label: 'Europe (Ireland)', flag: '🇮🇪' },
    ],
  },
}

/** Recorded from `/databases/presets` in `us-east-2`, answered by the `type` asked for. */
export const DATABASE_PRESETS: StubRoutes = {
  'GET /databases/presets': (request: RecordedRequest) => ({
    data:
      request.query.get('type') === 'laravel_mysql'
        ? [
            {
              key: 'dev',
              label: 'Dev',
              config: {
                suspend_seconds: 300,
                retention_days: 1,
                size: 'mysql-flex-512mb',
                storage: 5,
                uses_scheduled_snapshots: true,
                is_public: false,
              },
            },
            {
              key: 'prod',
              label: 'Prod',
              config: {
                retention_days: 7,
                size: 'mysql-flex-2gb',
                storage: 20,
                uses_scheduled_snapshots: true,
                is_public: false,
              },
            },
            {
              key: 'scale',
              label: 'Scale',
              config: {
                retention_days: 14,
                size: 'mysql-pro-16gb',
                storage: 200,
                uses_scheduled_snapshots: true,
                is_public: false,
              },
            },
          ]
        : [
            {
              key: 'dev',
              label: 'Dev',
              config: { cu_min: 0.25, cu_max: 0.25, suspend_seconds: 300, retention_days: 1 },
            },
            {
              key: 'prod',
              label: 'Prod',
              config: { cu_min: 0.25, cu_max: 1, suspend_seconds: 0, retention_days: 7 },
            },
            {
              key: 'scale',
              label: 'Scale',
              config: { cu_min: 1, cu_max: 4, suspend_seconds: 0, retention_days: 14 },
            },
          ],
  }),
}

/** Recorded from `/websocket-servers/types`. The top tier is off the plan, as it was there. */
/** Both generations of managed-queue size, previous first, as `/instances/sizes` sends them. */
export const MANAGED_QUEUE_SIZES: StubRoutes = {
  'GET /instances/sizes': {
    data: {
      general: [],
      managed_queue: [
        {
          name: 'mq-pro-256mb',
          label: 'Pro',
          description: '256 MiB',
          cpu_type: 'pro',
          compute_class: 'mq',
          cpu_count: 1,
          memory_mib: 256,
        },
        {
          name: 'mq.flex.256mb',
          label: 'Flex',
          description: '256 MiB',
          cpu_type: 'flex',
          compute_class: 'mq',
          cpu_count: 1,
          memory_mib: 256,
        },
      ],
    },
  },
}

export const WEBSOCKET_TYPES: StubRoutes = {
  'GET /websocket-servers/types': {
    data: [
      {
        type: 'reverb',
        label: 'Laravel Reverb',
        available: true,
        regions: [
          'us-east-1',
          'us-east-2',
          'ca-central-1',
          'eu-central-1',
          'eu-west-1',
          'eu-west-2',
          'ap-southeast-1',
          'ap-southeast-2',
          'ap-northeast-1',
        ],
        max_connections: [
          { value: 100, label: '100', available: true },
          { value: 200, label: '200', available: true },
          { value: 500, label: '500', available: true },
          { value: 2000, label: '2,000', available: true },
          { value: 5000, label: '5,000', available: true },
          { value: 10000, label: '10,000', available: false },
        ],
      },
    ],
  },
}

// Not JSON:API: two phases of parsed steps, and the deployment's status in `meta`. A step only
// carries `output`, `duration_ms` and `time` once it has them — Cloud filters out the nulls.
export const DEPLOYMENT_LOGS = {
  data: {
    build: {
      available: true,
      steps: [
        {
          step: 'git.clone',
          status: 'finished',
          description: 'Cloning application source control repository',
          duration_ms: 4210,
          time: '00:00:04',
        },
        {
          step: 'php.command',
          status: 'failed',
          description: 'Running build commands',
          output: 'npm ERR! missing script: build',
          duration_ms: 12000,
          time: '00:00:16',
        },
        { step: 'image.upload', status: 'cancelled', description: 'Uploading application' },
      ],
    },
    deploy: { available: false, steps: [] },
  },
  meta: { deployment_status: 'build.failed' },
}
