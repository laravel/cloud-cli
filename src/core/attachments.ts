import { fetchCaches } from './resolve-cache.js'
import { fetchDatabaseClusters } from './resolve-database-cluster.js'
import { fetchModelGatewayKeys } from './resolve-model-gateway.js'
import { fetchWebsocketApplications, fetchWebsocketClusters } from './resolve-websocket.js'
import type { ResolverContext } from './resolvers.js'
import { allOf } from '@laravel/baton/core'

/**
 * Picking the database, cache, WebSocket application or Model gateway key an environment is wired
 * to.
 *
 * Each is two questions when there is a choice to make and one when there is not: a database lives
 * inside a cluster and an application inside a WebSocket cluster, so the parent is only asked
 * about when more than one has anything in it. An environment that already has something attached
 * can also detach, which is what the empty option means.
 */

const DETACH = { value: '', label: '— Detach —' }

/** The current one is marked so a list of similar names is still tellable apart. */
const option = (id: string, name: string, currentId: string | null) => ({
  value: id,
  label: id === currentId ? `${name} (current)` : name,
})

const withDetach = <T>(options: T[], currentId: string | null): (T | typeof DETACH)[] =>
  currentId === null || currentId === '' ? options : [DETACH, ...options]

export async function selectDatabase(
  context: ResolverContext,
  current: string | undefined,
  currentId: string | null,
  fail: (message: string) => never,
): Promise<string> {
  const { ui } = context

  const clusters = (
    await ui.spin('Fetching databases...', () =>
      allOf((page) => fetchDatabaseClusters(context, page), 'database clusters'),
    )
  ).filter((cluster) => cluster.schemas.length > 0)

  if (clusters.length === 0) {
    fail(
      'No databases found. Create one with `cloud database-cluster:create` and `cloud database:create`.',
    )
  }

  const holding =
    clusters.find((cluster) => cluster.schemas.some((schema) => schema.id === currentId)) ?? null

  const [sole] = clusters
  let chosen = sole

  if (clusters.length > 1) {
    const clusterId = await ui.select({
      label: 'Database cluster',
      options: withDetach(
        clusters.map((cluster) => ({ value: cluster.id, label: cluster.name })),
        currentId,
      ),
      defaultValue: holding?.id ?? '',
    })

    if (clusterId === '') {
      return ''
    }

    chosen = clusters.find((cluster) => cluster.id === clusterId)
  }

  if (chosen === undefined) {
    return ''
  }

  return ui.select({
    label: 'Database to attach',
    options: withDetach(
      chosen.schemas.map((schema) => option(schema.id, schema.name, currentId)),
      currentId,
    ),
    defaultValue: current ?? (chosen.id === holding?.id ? (currentId ?? '') : ''),
  })
}

export async function selectCache(
  context: ResolverContext,
  current: string | undefined,
  currentId: string | null,
  fail: (message: string) => never,
): Promise<string> {
  const { ui } = context
  const caches = await ui.spin('Fetching caches...', () =>
    allOf((page) => fetchCaches(context, page), 'caches'),
  )

  if (caches.length === 0) {
    fail('No caches found. Create one with `cloud cache:create`.')
  }

  return ui.select({
    label: 'Cache to attach',
    options: withDetach(
      caches.map((cache) => option(cache.id, cache.name, currentId)),
      currentId,
    ),
    defaultValue: current ?? currentId ?? '',
  })
}

export async function selectWebsocketApplication(
  context: ResolverContext,
  current: string | undefined,
  currentId: string | null,
  fail: (message: string) => never,
): Promise<string> {
  const { ui } = context

  const clusters = await ui.spin('Fetching WebSocket clusters...', () =>
    allOf((page) => fetchWebsocketClusters(context, page), 'WebSocket clusters'),
  )

  if (clusters.length === 0) {
    fail(
      'No WebSocket clusters found. Create one with `cloud websocket-cluster:create` and `cloud websocket-application:create`.',
    )
  }

  const holding =
    clusters.find((cluster) => cluster.applicationIds.includes(currentId ?? '')) ?? null

  const [sole] = clusters
  let chosen = sole

  if (clusters.length > 1) {
    const clusterId = await ui.select({
      label: 'WebSocket cluster',
      options: withDetach(
        clusters.map((cluster) => ({ value: cluster.id, label: cluster.name })),
        currentId,
      ),
      defaultValue: holding?.id ?? '',
    })

    if (clusterId === '') {
      return ''
    }

    chosen = clusters.find((cluster) => cluster.id === clusterId)
  }

  if (chosen === undefined) {
    return ''
  }

  const applications = await ui.spin('Fetching WebSocket applications...', () =>
    allOf((page) => fetchWebsocketApplications(context, chosen.id, page), 'WebSocket applications'),
  )

  if (applications.length === 0) {
    fail(
      'No WebSocket applications in that cluster. Create one with `cloud websocket-application:create`.',
    )
  }

  return ui.select({
    label: 'WebSocket application to attach',
    options: withDetach(
      applications.map((application) => option(application.id, application.name, currentId)),
      currentId,
    ),
    defaultValue: current ?? (chosen.id === holding?.id ? (currentId ?? '') : ''),
  })
}

export async function selectModelGatewayKey(
  context: ResolverContext,
  current: string | undefined,
  currentId: string | null,
  fail: (message: string) => never,
): Promise<string> {
  const { ui } = context

  // A revoked key is listed for 14 days but can't be attached.
  const keys = (
    await ui.spin('Fetching Model gateway keys...', () =>
      allOf((page) => fetchModelGatewayKeys(context, page), 'Model gateway keys'),
    )
  ).filter((key) => key.revokedAt === null)

  if (keys.length === 0 && (currentId === null || currentId === '')) {
    fail('No Model gateway keys found. Create one with `cloud model-gateway-key:create`.')
  }

  return ui.select({
    label: 'Model gateway key to attach',
    options: withDetach(
      keys.map((key) => option(key.id, key.name, currentId)),
      currentId,
    ),
    defaultValue: current ?? currentId ?? '',
  })
}
