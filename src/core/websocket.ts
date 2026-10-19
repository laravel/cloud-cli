import type { WebsocketServerMaxConnection } from '../api/requests.js'
import type { WebsocketClusterTier, WebsocketClusterType } from '../models/types.js'
import { CloudError } from './errors.js'
import type { ResolverContext } from './resolvers.js'

/** What a WebSocket cluster can be. A plain list off `/websocket-servers/types`, not a resource. */
export const fetchWebsocketClusterTypes = async (
  context: ResolverContext,
): Promise<WebsocketClusterType[]> => {
  const { data } = await context.client.GET('/websocket-servers/types')

  return (data?.data ?? []).map((type) => ({
    type: type.type,
    label: type.label,
    available: type.available,
    regions: [...type.regions],
    maxConnections: type.max_connections.map((tier) => ({
      value: tier.value,
      label: tier.label,
      available: tier.available,
    })),
  }))
}

/** The one type a cluster is created as, refused by name when the organization can't have it. */
export function creatableType(types: readonly WebsocketClusterType[]): WebsocketClusterType {
  const type = requireType(types, 'reverb')

  if (!type.available) {
    throw new CloudError(`Your organization cannot create ${type.label} clusters.`)
  }

  return type
}

export function requireType(
  types: readonly WebsocketClusterType[],
  name: string,
): WebsocketClusterType {
  const type = types.find((candidate) => candidate.type === name)

  if (type === undefined) {
    throw new CloudError(`Unknown WebSocket cluster type [${name}].`)
  }

  return type
}

/** The tiers the plan allows, smallest first, since the API sends them in no promised order. */
export function offeredTiers(
  type: WebsocketClusterType,
): [WebsocketClusterTier, ...WebsocketClusterTier[]] {
  const [first, ...rest] = type.maxConnections
    .filter((tier) => tier.available)
    .sort((a, b) => a.value - b.value)

  if (first === undefined) {
    throw new CloudError(
      `Your plan does not include any max connection tiers for ${type.label} clusters.`,
    )
  }

  return [first, ...rest]
}

/**
 * A tier this type offers on this plan, checked against what the API just sent. The static enum
 * holds every tier and knows nothing of plans, so it is asserted after rather than checked.
 */
export function requireMaxConnections(
  type: WebsocketClusterType,
  value: string | number,
): WebsocketServerMaxConnection {
  const allowed = offeredTiers(type)
    .map((tier) => tier.value)
    .join(', ')
  const tier = type.maxConnections.find((candidate) => String(candidate.value) === String(value))

  if (tier === undefined) {
    throw new CloudError(`Unknown max connections [${value}]. Use one of: ${allowed}.`)
  }

  if (!tier.available) {
    throw new CloudError(
      `Your plan does not include ${tier.value} max connections. Use one of: ${allowed}.`,
    )
  }

  return tier.value as WebsocketServerMaxConnection
}

export const smallestTier = (type: WebsocketClusterType): WebsocketServerMaxConnection =>
  offeredTiers(type)[0].value as WebsocketServerMaxConnection

export const tierOptions = (type: WebsocketClusterType): { value: string; label: string }[] =>
  offeredTiers(type).map((tier) => ({ value: String(tier.value), label: tier.label }))

/** The prompt puts one origin per line and the flag separates them with commas. */
export const originsFrom = (value: string): string[] =>
  value.split(/[\s,]+/).filter((origin) => origin !== '')
