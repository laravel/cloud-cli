import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { WebsocketApplicationModel } from '../models/websocket-application.js'
import { WebsocketClusterModel } from '../models/websocket-cluster.js'
import type { WebsocketApplication, WebsocketCluster } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'
import { memoize } from './memoize.js'

export type WebsocketClusterFilters = {
  type?: string | undefined
  region?: string | undefined
  status?: string | undefined
}

export const fetchWebsocketClusters = async (
  context: ResolverContext,
  page = 1,
  filters: WebsocketClusterFilters = {},
): Promise<Page<WebsocketCluster>> => {
  const { data } = await context.client.GET('/websocket-servers', {
    params: {
      query: {
        include: ['applications'],
        ...pageQuery(page),
        ...(filters.type === undefined ? {} : { 'filter[type]': filters.type }),
        ...(filters.region === undefined ? {} : { 'filter[region]': filters.region }),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
      },
    },
  })

  return toPage(data, (resource) => WebsocketClusterModel.fromResource(resource))
}

/** One definition, read by `websocket-cluster:list` and by the picker. */
export const WEBSOCKET_CLUSTER_COLUMNS = {
  headers: ['ID', 'Name', 'Region', 'Status'],
  row: (cluster: WebsocketCluster) => [cluster.id, cluster.name, cluster.region, cluster.status],
}

export const resolveWebsocketCluster = resolver<WebsocketCluster>({
  label: 'WebSocket cluster',
  listCommand: 'websocket-cluster:list',
  words: { singular: 'WebSocket cluster', available: 'clusters' },
  isId: (identifier) => identifier.startsWith(ID_PREFIX.websocketCluster),
  id: (cluster) => cluster.id,
  name: (cluster) => cluster.name,
  fetchOne: (context, id) =>
    nullIfNotFound(async () => {
      const { data } = await context.client.GET('/websocket-servers/{websocketServer}', {
        params: { path: { websocketServer: id }, query: { include: ['applications'] } },
      })

      return data === undefined ? null : WebsocketClusterModel.fromResource(data.data)
    }),
  fetchPage: (context, page) => fetchWebsocketClusters(context, page),
  columns: WEBSOCKET_CLUSTER_COLUMNS,
})

export const fetchWebsocketApplications = async (
  context: ResolverContext,
  clusterId: string,
  page = 1,
): Promise<Page<WebsocketApplication>> => {
  const { data } = await context.client.GET('/websocket-servers/{websocketServer}/applications', {
    params: {
      path: { websocketServer: clusterId },
      query: { include: ['server'], ...pageQuery(page) },
    },
  })

  return toPage(data, (resource) =>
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
  const scope = memoize(async (): Promise<WebsocketCluster> =>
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
    fetchPage: async (inner, page) => fetchWebsocketApplications(inner, (await scope()).id, page),
  })(context, identifier, { announce: options.announce })
}

/** A listed application carries no key or secret; only the single-resource endpoint does. */
export const fetchWebsocketApplication = (
  context: ResolverContext,
  id: string,
): Promise<WebsocketApplication | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/websocket-applications/{websocketApplication}', {
      params: { path: { websocketApplication: id }, query: { include: ['server'] } },
    })

    return data === undefined
      ? null
      : WebsocketApplicationModel.fromResource(data.data, data.included)
  })
