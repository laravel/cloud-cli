import { WebsocketApplicationModel } from '../models/websocket-application.js'
import { WebsocketClusterModel } from '../models/websocket-cluster.js'
import type { WebsocketApplication, WebsocketCluster } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'
import { memoise } from './memoise.js'

const notFound = async <T>(work: () => Promise<T | null>): Promise<T | null> => {
  const { CloudApiError } = await import('../api/errors.js')

  try {
    return await work()
  } catch (error) {
    if (error instanceof CloudApiError && error.isNotFound) {
      return null
    }

    throw error
  }
}

export const fetchWebsocketClusters = async (
  context: ResolverContext,
): Promise<WebsocketCluster[]> => {
  const { data } = await context.client.GET('/websocket-servers', {
    params: { query: { include: ['applications'] } },
  })

  return (data?.data ?? []).map((resource) => WebsocketClusterModel.fromResource(resource))
}

/** One definition, read by `websocket-cluster:list` and by the picker. */
export const WEBSOCKET_CLUSTER_COLUMNS = {
  headers: ['ID', 'Name', 'Region', 'Status'],
  row: (cluster: WebsocketCluster) => [cluster.name, cluster.region, cluster.status],
}

export const resolveWebsocketCluster = resolver<WebsocketCluster>({
  label: 'WebSocket cluster',
  listCommand: 'websocket-cluster:list',
  words: { singular: 'WebSocket cluster', available: 'clusters' },
  isId: (identifier) => identifier.startsWith(ID_PREFIX.websocketCluster),
  id: (cluster) => cluster.id,
  name: (cluster) => cluster.name,
  fetchOne: (context, id) =>
    notFound(async () => {
      const { data } = await context.client.GET('/websocket-servers/{websocketServer}', {
        params: { path: { websocketServer: id }, query: { include: ['applications'] } },
      })

      return data === undefined ? null : WebsocketClusterModel.fromResource(data.data)
    }),
  fetchAll: fetchWebsocketClusters,
  columns: WEBSOCKET_CLUSTER_COLUMNS,
})

export const fetchWebsocketApplications = async (
  context: ResolverContext,
  clusterId: string,
): Promise<WebsocketApplication[]> => {
  const { data } = await context.client.GET('/websocket-servers/{websocketServer}/applications', {
    params: { path: { websocketServer: clusterId }, query: { include: ['server'] } },
  })

  return (data?.data ?? []).map((resource) =>
    WebsocketApplicationModel.fromResource(resource, data?.included),
  )
}

export function resolveWebsocketApplication(
  context: ResolverContext,
  identifier?: string,
  options: {
    cluster?: WebsocketCluster | string | undefined
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<WebsocketApplication> {
  const scope = memoise(async (): Promise<WebsocketCluster> =>
    typeof options.cluster === 'object' && options.cluster !== null
      ? options.cluster
      : resolveWebsocketCluster(context, options.cluster),
  )

  return resolver<WebsocketApplication>({
    label: 'WebSocket application',
    scope,
    listCommand: 'websocket-application:list',
    words: { singular: 'WebSocket application', available: 'applications' },
    isId: (candidate) => candidate.startsWith(ID_PREFIX.websocketApplication),
    id: (application) => application.id,
    name: (application) => application.name,
    fetchOne: fetchWebsocketApplication,
    fetchAll: async (inner) => fetchWebsocketApplications(inner, (await scope()).id),
  })(context, identifier, { announce: options.announce })
}

/** A listed application carries no key or secret; only the single-resource endpoint does. */
export const fetchWebsocketApplication = (
  context: ResolverContext,
  id: string,
): Promise<WebsocketApplication | null> =>
  notFound(async () => {
    const { data } = await context.client.GET('/websocket-applications/{websocketApplication}', {
      params: { path: { websocketApplication: id }, query: { include: ['server'] } },
    })

    return data === undefined
      ? null
      : WebsocketApplicationModel.fromResource(data.data, data.included)
  })
