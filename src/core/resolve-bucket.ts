import { sameResource } from '../api/jsonapi.js'
import { BucketKeyModel } from '../models/bucket-key.js'
import { BucketModel } from '../models/bucket.js'
import type { Bucket, BucketKey } from '../models/types.js'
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

export type BucketFilters = {
  type?: string | undefined
  status?: string | undefined
  visibility?: string | undefined
}

export const fetchBuckets = async (
  context: ResolverContext,
  filters: BucketFilters = {},
): Promise<Bucket[]> => {
  const { data } = await context.client.GET('/buckets', {
    params: {
      query: {
        include: ['keys'],
        // Omitted rather than sent empty: the API filters on a blank value and returns nothing.
        ...(filters.type === undefined ? {} : { 'filter[type]': filters.type }),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
        ...(filters.visibility === undefined ? {} : { 'filter[visibility]': filters.visibility }),
      },
    },
  })

  return (data?.data ?? []).map((resource) => BucketModel.fromResource(sameResource(resource)))
}

/** How a bucket reads in a table — the list command and the picker share it. */
export const BUCKET_COLUMNS = {
  headers: ['ID', 'Name', 'Type', 'Status', 'Visibility', 'Region'],
  row: (bucket: Bucket) => [bucket.name, bucket.type, bucket.status, bucket.visibility, '—'],
}

export const resolveBucket = resolver<Bucket>({
  label: 'Bucket',
  listCommand: 'bucket:list',
  isId: (identifier) => identifier.startsWith(ID_PREFIX.bucket),
  id: (bucket) => bucket.id,
  name: (bucket) => bucket.name,
  fetchOne: (context, id) =>
    notFound(async () => {
      const { data } = await context.client.GET('/buckets/{filesystem}', {
        params: { path: { filesystem: id }, query: { include: ['keys'] } },
      })

      return data === undefined ? null : BucketModel.fromResource(sameResource(data.data))
    }),
  fetchAll: fetchBuckets,
  columns: BUCKET_COLUMNS,
})

export const fetchBucketKeys = async (
  context: ResolverContext,
  bucketId: string,
): Promise<BucketKey[]> => {
  const { data } = await context.client.GET('/buckets/{filesystem}/keys', {
    params: { path: { filesystem: bucketId } },
  })

  return (data?.data ?? []).map((resource) => BucketKeyModel.fromResource(sameResource(resource)))
}

/** Scoped to a bucket, so the list it offers is that bucket's keys. */
export function resolveBucketKey(
  context: ResolverContext,
  bucket: Bucket,
  identifier?: string,
  options: {
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<BucketKey> {
  return resolver<BucketKey>({
    label: 'Key',
    listCommand: 'bucket-key:list',
    words: { subject: 'bucket key' },
    isId: (candidate) => candidate.startsWith(ID_PREFIX.bucketKey),
    id: (key) => key.id,
    name: (key) => key.name,
    fetchOne: fetchBucketKey,
    fetchAll: (inner) => fetchBucketKeys(inner, bucket.id),
  })(context, identifier, { announce: options.announce })
}

/** What a bucket key lists as is a summary; the secret access key only comes back from here. */
export const fetchBucketKey = (context: ResolverContext, id: string): Promise<BucketKey | null> =>
  notFound(async () => {
    const { data } = await context.client.GET('/bucket-keys/{filesystemKey}', {
      params: { path: { filesystemKey: id } },
    })

    return data === undefined ? null : BucketKeyModel.fromResource(sameResource(data.data))
  })
