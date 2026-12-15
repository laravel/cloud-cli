import { fetchBucketKeys, fetchBuckets } from './resolve-bucket.js'
import { fetchCaches } from './resolve-cache.js'
import { fetchDatabaseClusters } from './resolve-database-cluster.js'
import { fetchModelGatewayKeys } from './resolve-model-gateway.js'
import { fetchWebsocketApplications, fetchWebsocketClusters } from './resolve-websocket.js'
import type { ResolverContext } from './resolvers.js'
import { allOf } from '@laravel/baton/core'
import { cloud } from './laravel-cli.js'

/**
 * Picking the database, cache, WebSocket application, Model gateway key or buckets an environment
 * is wired to.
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
      `No databases found. Create one with \`${cloud()} database-cluster:create\` and \`${cloud()} database:create\`.`,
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
    fail(`No caches found. Create one with \`${cloud()} cache:create\`.`)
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
      `No WebSocket clusters found. Create one with \`${cloud()} websocket-cluster:create\` and \`${cloud()} websocket-application:create\`.`,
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
      `No WebSocket applications in that cluster. Create one with \`${cloud()} websocket-application:create\`.`,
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
    fail(`No Model gateway keys found. Create one with \`${cloud()} model-gateway-key:create\`.`)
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

/** The API's own rule, which also keeps out the `:` and `,` that `--bucket-keys` entries use. */
export const DISK_NAME = /^[A-Za-z0-9 _-]{1,40}$/

/**
 * Every bucket the environment should end up with, as `--bucket-keys` spells it: the API replaces
 * the whole list, and does not say which key or disk an attached bucket uses, so nothing can be
 * kept from what is there now. The empty answer detaches them all.
 */
export async function selectBucketKeys(
  context: ResolverContext,
  fail: (message: string) => never,
): Promise<string> {
  const { ui } = context
  const buckets = await ui.spin('Fetching buckets...', () =>
    allOf((page) => fetchBuckets(context, {}, page), 'buckets'),
  )

  if (buckets.length === 0) {
    fail(`No buckets found. Create one with \`${cloud()} bucket:create\`.`)
  }

  const entries: string[] = []
  let hasDefault = false

  do {
    const bucketId = await ui.select({
      label: entries.length === 0 ? 'Bucket' : 'Another bucket',
      options: [
        ...(entries.length === 0 ? [{ value: '', label: '— Detach all —' }] : []),
        ...buckets.map((bucket) => ({ value: bucket.id, label: bucket.name })),
      ],
    })

    if (bucketId === '') {
      return ''
    }

    const keys = await ui.spin('Fetching bucket keys...', () =>
      allOf((page) => fetchBucketKeys(context, bucketId, page), 'bucket keys'),
    )

    if (keys.length === 0) {
      fail(`That bucket has no keys. Create one with \`${cloud()} bucket-key:create\`.`)
    }

    const keyId = await ui.select({
      label: 'Bucket key',
      options: keys.map((key) => ({ value: key.id, label: `${key.name} (${key.permission})` })),
    })

    const disk = await ui.text({
      label: 'Disk name',
      placeholder: 'public',
      required: true,
      validate: (name) =>
        DISK_NAME.test(name)
          ? undefined
          : 'Use up to 40 letters, numbers, spaces, dashes or underscores.',
    })

    const isDefault: boolean =
      !hasDefault && (await ui.confirm({ label: 'Make it the default disk?', defaultValue: false }))

    hasDefault ||= isDefault
    entries.push(isDefault ? `${keyId}:${disk}:default` : `${keyId}:${disk}`)
  } while (await ui.confirm({ label: 'Attach another bucket?', defaultValue: false }))

  return entries.join(',')
}
