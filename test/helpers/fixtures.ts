import type { StubRoutes } from './stub-api.js'

/**
 * JSON:API shapes, built rather than transcribed.
 *
 * Every hand-written fixture in this repo has at some point agreed with the code and disagreed
 * with the API — the database preset sizes twice. These stay honest by being thin: a resource is
 * `{id, type, attributes, relationships}` and nothing here invents a field name. What a fixture
 * asserts is the *mapping*, so an attribute key spelled wrong shows up as a missing value rather
 * than as a passing test.
 *
 * **A relationship is only present when it was asked for.** `timacdonald/json-api` serializes
 * `->only($this->requestedIncludes($request))`, so a resource fetched without `?include=` carries
 * no `relationships` key at all. Pass them explicitly, the way the API would.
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
