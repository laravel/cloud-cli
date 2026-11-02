import { nullIfNotFound } from '../api/errors.js'
import { sameResource } from '../api/jsonapi.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { BucketKeyModel } from '../models/bucket-key.js'
import { BucketModel } from '../models/bucket.js'
import type { Bucket, BucketKey } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'

export type BucketFilters = {
  type?: string | undefined
  status?: string | undefined
  visibility?: string | undefined
}

export const fetchBuckets = async (
  context: ResolverContext,
  filters: BucketFilters = {},
  page = 1,
): Promise<Page<Bucket>> => {
  const { data } = await context.client.GET('/buckets', {
    params: {
      query: {
        include: ['keys'],
        // Omitted rather than sent empty: the API filters on a blank value and returns nothing.
        ...(filters.type === undefined ? {} : { 'filter[type]': filters.type }),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
        ...(filters.visibility === undefined ? {} : { 'filter[visibility]': filters.visibility }),
        ...pageQuery(page),
      },
    },
  })

  return toPage(data, (resource) => BucketModel.fromResource(sameResource(resource)))
}

/** How a bucket reads in a table — the list command and the picker share it. */
export const BUCKET_COLUMNS = {
  headers: ['ID', 'Name', 'Type', 'Status', 'Visibility', 'Region'],
  row: (bucket: Bucket) => [
    bucket.id,
    bucket.name,
    bucket.type,
    bucket.status,
    bucket.visibility,
    '—',
  ],
}

export const resolveBucket = resolver<Bucket>({
  label: 'Bucket',
  listCommand: 'bucket:list',
  isId: (identifier) => identifier.startsWith(ID_PREFIX.bucket),
  id: (bucket) => bucket.id,
  name: (bucket) => bucket.name,
  fetchOne: (context, id) =>
    nullIfNotFound(async () => {
      const { data } = await context.client.GET('/buckets/{filesystem}', {
        params: { path: { filesystem: id }, query: { include: ['keys'] } },
      })

      return data === undefined ? null : BucketModel.fromResource(sameResource(data.data))
    }),
  fetchPage: (context, page) => fetchBuckets(context, {}, page),
  columns: BUCKET_COLUMNS,
})

export const fetchBucketKeys = async (
  context: ResolverContext,
  bucketId: string,
  page = 1,
): Promise<Page<BucketKey>> => {
  const { data } = await context.client.GET('/buckets/{filesystem}/keys', {
    params: { path: { filesystem: bucketId }, query: pageQuery(page) },
  })

  return toPage(data, (resource) => BucketKeyModel.fromResource(sameResource(resource)))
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
    label: 'Bucket key',
    listCommand: 'bucket-key:list',
    isId: (candidate) => candidate.startsWith(ID_PREFIX.bucketKey),
    id: (key) => key.id,
    name: (key) => key.name,
    fetchOne: fetchBucketKey,
    fetchPage: (inner, page) => fetchBucketKeys(inner, bucket.id, page),
  })(context, identifier, { announce: options.announce })
}

/** What a bucket key lists as is a summary; the secret access key only comes back from here. */
export const fetchBucketKey = (context: ResolverContext, id: string): Promise<BucketKey | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/bucket-keys/{filesystemKey}', {
      params: { path: { filesystemKey: id } },
    })

    return data === undefined ? null : BucketKeyModel.fromResource(sameResource(data.data))
  })
