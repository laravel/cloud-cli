import { WebsocketApplicationModel } from '../models/websocket-application.js'
import { WebsocketClusterModel } from '../models/websocket-cluster.js'
import type { WebsocketApplication, WebsocketCluster } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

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
  const { data } = await context.client.GET('/websocket-servers')

  return (data?.data ?? []).map((resource) => WebsocketClusterModel.fromResource(resource))
}

export const resolveWebsocketCluster = resolver<WebsocketCluster>({
  label: 'WebSocket cluster',
  listCommand: 'websocket-cluster:list',
  isId: (identifier) => identifier.startsWith(ID_PREFIX.websocketCluster),
  id: (cluster) => cluster.id,
  name: (cluster) => cluster.name,
  fetchOne: (context, id) =>
    notFound(async () => {
      const { data } = await context.client.GET('/websocket-servers/{websocketServer}', {
        params: { path: { websocketServer: id } },
      })

      return data === undefined ? null : WebsocketClusterModel.fromResource(data.data)
    }),
  fetchAll: fetchWebsocketClusters,
})

export const fetchWebsocketApplications = async (
  context: ResolverContext,
  clusterId: string,
): Promise<WebsocketApplication[]> => {
  const { data } = await context.client.GET('/websocket-servers/{websocketServer}/applications', {
    params: { path: { websocketServer: clusterId } },
  })

  return (data?.data ?? []).map((resource) => WebsocketApplicationModel.fromResource(resource))
}

export function resolveWebsocketApplication(
  context: ResolverContext,
  identifier?: string,
  options: { cluster?: WebsocketCluster | string | undefined } = {},
): Promise<WebsocketApplication> {
  return resolver<WebsocketApplication>({
    label: 'WebSocket application',
    listCommand: 'websocket-application:list',
    isId: (candidate) => candidate.startsWith(ID_PREFIX.websocketApplication),
    id: (application) => application.id,
    name: (application) => application.name,
    fetchOne: (inner, id) =>
      notFound(async () => {
        const { data } = await inner.client.GET('/websocket-applications/{websocketApplication}', {
          params: { path: { websocketApplication: id } },
        })

        return data === undefined ? null : WebsocketApplicationModel.fromResource(data.data)
      }),
    fetchAll: async (inner) => {
      const cluster =
        typeof options.cluster === 'object' && options.cluster !== null
          ? options.cluster
          : await resolveWebsocketCluster(inner, options.cluster)

      return fetchWebsocketApplications(inner, cluster.id)
    },
  })(context, identifier)
}
