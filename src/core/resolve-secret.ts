import { SecretModel } from '../models/secret.js'
import type { Secret } from '../models/types.js'
import { dateTime } from './format.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export const fetchSecrets = async (context: ResolverContext): Promise<Secret[]> => {
  const { data } = await context.client.GET('/secrets')

  return (data?.data ?? []).map((resource) => SecretModel.fromResource(resource))
}

/** How a secret reads in a table — the list command and the picker share it. */
export const SECRET_COLUMNS = {
  headers: ['ID', 'Name', 'Notes', 'Created At'],
  row: (secret: Secret) => [secret.key, secret.notes ?? '—', dateTime(secret.createdAt) ?? '—'],
}

export const resolveSecret = resolver<Secret>({
  label: 'Secret',
  listCommand: 'secret:list',
  words: { identifier: 'secret ID', available: 'secret IDs' },
  isId: (identifier) => identifier.startsWith(ID_PREFIX.secret),
  id: (secret) => secret.id,
  // Secrets are named by their key, which is what the list and the prompts show.
  name: (secret) => secret.key,
  fetchOne: async (context, id) => (await fetchSecrets(context)).find((s) => s.id === id) ?? null,
  fetchAll: fetchSecrets,
  columns: SECRET_COLUMNS,
})
