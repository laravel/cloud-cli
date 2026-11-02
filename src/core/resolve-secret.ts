import { type Page, listing } from '@laravel/baton/core'
import type { pathsSecretsGetParametersQuerySortValues } from '../api/schema.js'
import { pageQuery, toPage } from '../api/pages.js'
import { SecretModel } from '../models/secret.js'
import type { Secret } from '../models/types.js'
import { dateTime } from './format.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export type SecretSort = (typeof pathsSecretsGetParametersQuerySortValues)[number]

export const fetchSecrets = async (
  context: ResolverContext,
  page = 1,
  filters: { key?: string | undefined; sort?: SecretSort | undefined } = {},
): Promise<Page<Secret>> => {
  const { data } = await context.client.GET('/secrets', {
    params: {
      query: {
        ...pageQuery(page),
        ...(filters.key === undefined ? {} : { 'filter[key]': filters.key }),
        ...(filters.sort === undefined ? {} : { sort: [filters.sort] }),
      },
    },
  })

  return toPage(data, (resource) => SecretModel.fromResource(resource))
}

/**
 * The secrets attached to an environment. There is no endpoint of their own; they arrive as an
 * include on the environment, which is never paged, so this is all of them.
 */
export async function fetchAttachedSecrets(
  context: ResolverContext,
  environmentId: string,
): Promise<Secret[]> {
  const { data } = await context.client.GET('/environments/{environment}', {
    params: { path: { environment: environmentId }, query: { include: ['secrets'] } },
  })

  return (data?.included ?? [])
    .filter((resource) => resource.type === 'secrets')
    .map((resource) => SecretModel.fromResource(resource))
}

/** How a secret reads in a table — the list command and the picker share it. */
export const SECRET_COLUMNS = {
  headers: ['ID', 'Name', 'Notes', 'Created At'],
  row: (secret: Secret) => [
    secret.id,
    secret.key,
    secret.notes ?? '—',
    dateTime(secret.createdAt) ?? '—',
  ],
}

export const resolveSecret = resolver<Secret>({
  label: 'Secret',
  listCommand: 'secret:list',
  words: { identifier: 'secret ID', available: 'secret IDs' },
  isId: (identifier) => identifier.startsWith(ID_PREFIX.secret),
  id: (secret) => secret.id,
  // Secrets are named by their key, which is what the list and the prompts show.
  name: (secret) => secret.key,
  // There is no `GET /secrets/{secret}`, so an id is found by walking the list.
  fetchOne: (context, id) =>
    listing((page) => fetchSecrets(context, page), { noun: 'secrets' })
      .find((secret) => secret.id === id)
      .then((secret) => secret ?? null),
  fetchPage: (context, page, key) => fetchSecrets(context, page, { key }),
  filtersByName: true,
  columns: SECRET_COLUMNS,
})
