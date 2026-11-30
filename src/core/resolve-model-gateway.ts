import type { Page } from '@laravel/baton/core'
import { nullIfNotFound } from '../api/errors.js'
import { sameResource } from '../api/jsonapi.js'
import { pageQuery, toPage } from '../api/pages.js'
import type { pathsModelGatewayKeysGetParametersQuerySortValues } from '../api/schema.js'
import { fromWire } from '../models/gateway-model.js'
import { dollars } from '../models/model-gateway-credits.js'
import { keyHint, ModelGatewayKeyModel } from '../models/model-gateway-key.js'
import type { GatewayModel, ModelGatewayKey } from '../models/types.js'
import { CloudError } from './errors.js'
import { dateTime } from './format.js'
import { toCents } from './model-gateway-credits.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export type ModelGatewayKeySort = (typeof pathsModelGatewayKeysGetParametersQuerySortValues)[number]

export const fetchModelGatewayKeys = async (
  context: ResolverContext,
  page = 1,
  filters: { name?: string | undefined; sort?: ModelGatewayKeySort | undefined } = {},
): Promise<Page<ModelGatewayKey>> => {
  const { data } = await context.client.GET('/model-gateway/keys', {
    params: {
      query: {
        include: ['environments'],
        ...pageQuery(page),
        ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
        ...(filters.sort === undefined ? {} : { sort: [filters.sort] }),
      },
    },
  })

  return toPage(data, (resource) =>
    ModelGatewayKeyModel.fromResource(sameResource(resource), data?.included),
  )
}

export const fetchModelGatewayKey = (
  context: ResolverContext,
  id: string,
): Promise<ModelGatewayKey | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/model-gateway/keys/{modelGatewayKey}', {
      params: { path: { modelGatewayKey: id }, query: { include: ['environments'] } },
    })

    return data === undefined
      ? null
      : ModelGatewayKeyModel.fromResource(sameResource(data.data), data.included)
  })

export const keyStatus = (key: ModelGatewayKey): string =>
  key.revokedAt !== null ? 'Revoked' : key.budgetExhaustedAt !== null ? 'Budget reached' : 'Active'

export const budgetLabel = (cents: number | null): string =>
  cents === null ? 'None' : `${dollars(cents)} per billing period`

/**
 * A budget as someone types it, in dollars, into the cents the API counts. Empty means no budget.
 * The range is left to the API, which names it in its 422.
 */
export function budgetCents(entered: string): number | null {
  if (entered.trim() === '') {
    return null
  }

  const cents = toCents(entered)

  if (cents === null) {
    throw new CloudError(`${BUDGET_FORMAT} Got [${entered}].`, { code: 'invalid_usage' })
  }

  return cents
}

export const budgetProblem = (entered: string): string | undefined =>
  entered.trim() === '' || toCents(entered) !== null ? undefined : BUDGET_FORMAT

const BUDGET_FORMAT = 'The budget must be an amount in dollars, such as 50 or 50.25.'

/** The dashboard's words, from `ModelGatewayKeyAccessLevel` in Cloud. */
export const ACCESS_LEVELS = [
  {
    value: 'external',
    label: 'External',
    option: 'External: accepted from anywhere, including outside Laravel Cloud',
  },
  {
    value: 'internal',
    label: 'Internal',
    option: 'Internal: accepted only from attached environments on Laravel Cloud',
  },
] as const

export const accessLevelLabel = (level: string): string =>
  ACCESS_LEVELS.find((option) => option.value === level)?.label ?? level

/** How a key reads in a table — the list command and the picker share it. */
export const MODEL_GATEWAY_KEY_COLUMNS = {
  headers: ['ID', 'Name', 'Key', 'Access', 'Budget', 'Status', 'Last Used', 'Created At'],
  row: (key: ModelGatewayKey) => [
    key.id,
    key.name,
    keyHint(key),
    accessLevelLabel(key.accessLevel),
    key.budgetCents === null ? '—' : dollars(key.budgetCents),
    keyStatus(key),
    dateTime(key.lastAccessedAt) ?? '—',
    dateTime(key.createdAt) ?? '—',
  ],
}

const keyResolver = (activeOnly: boolean) =>
  resolver<ModelGatewayKey>({
    label: 'Model gateway key',
    listCommand: 'model-gateway-key:list',
    isId: (identifier) => identifier.startsWith(ID_PREFIX.modelGatewayKey),
    id: (key) => key.id,
    name: (key) => key.name,
    fetchOne: fetchModelGatewayKey,
    fetchPage: async (context, page, name) => {
      const found = await fetchModelGatewayKeys(context, page, { name })

      return activeOnly
        ? { ...found, items: found.items.filter((key) => key.revokedAt === null) }
        : found
    },
    filtersByName: true,
    columns: MODEL_GATEWAY_KEY_COLUMNS,
  })

/** Any key the API still lists, revoked ones included. */
export const resolveModelGatewayKey = keyResolver(false)

const pickActive = keyResolver(true)

/**
 * Only keys that can still be changed: a revoked key cannot. The picker leaves revoked keys out;
 * an id fetches whatever it names, so that is refused by name.
 */
export async function resolveActiveModelGatewayKey(
  context: ResolverContext,
  identifier?: string,
): Promise<ModelGatewayKey> {
  const key = await pickActive(context, identifier)

  if (key.revokedAt !== null) {
    throw new CloudError(`Model gateway key \`${key.name}\` is revoked.`)
  }

  return key
}

export type GatewayModelFilters = {
  name?: string | undefined
  id?: string | undefined
  provider?: string | undefined
  format?: string | undefined
}

export const fetchGatewayModels = async (
  context: ResolverContext,
  page = 1,
  filters: GatewayModelFilters = {},
): Promise<Page<GatewayModel>> => {
  const { data } = await context.client.GET('/model-gateway/models', {
    params: {
      query: {
        ...pageQuery(page),
        ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
        ...(filters.id === undefined ? {} : { 'filter[id]': filters.id }),
        ...(filters.provider === undefined ? {} : { 'filter[provider]': filters.provider }),
        ...(filters.format === undefined ? {} : { 'filter[format]': filters.format }),
      },
    },
  })

  return toPage(data, fromWire)
}

export const fetchGatewayModel = (
  context: ResolverContext,
  id: string,
): Promise<GatewayModel | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/model-gateway/models/{model}', {
      params: { path: { model: id } },
    })

    return data === undefined ? null : fromWire(data.data)
  })

/** How a model reads in a table — the list command and the picker share it. */
export const GATEWAY_MODEL_COLUMNS = {
  headers: ['ID', 'Name', 'Provider', 'Format', 'Context Window'],
  row: (model: GatewayModel) => [
    model.id,
    model.name,
    model.providerLabel,
    model.format,
    model.contextWindow === null ? '—' : model.contextWindow.toLocaleString('en-US'),
  ],
}

export const resolveGatewayModel = resolver<GatewayModel>({
  label: 'Model',
  listCommand: 'model-gateway-model:list',
  // Ids take several shapes (`openai/gpt-oss-120b`, `claude-sonnet-4-5`) and never a space; a
  // miss falls through to the name filter.
  isId: (identifier) => !/\s/.test(identifier),
  id: (model) => model.id,
  name: (model) => model.name,
  fetchOne: fetchGatewayModel,
  fetchPage: (context, page, name) => fetchGatewayModels(context, page, { name }),
  filtersByName: true,
  columns: GATEWAY_MODEL_COLUMNS,
})
