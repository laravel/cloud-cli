import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { InstanceModel } from '../models/instance.js'
import type { Environment, Instance } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolveEnvironment } from './resolve-environment.js'
import type { ResolverContext } from './resolvers.js'
import { resolver } from './resolve.js'
import { replicaRange } from '../models/instance.js'
import { memoize } from './memoize.js'

export type InstanceFilters = {
  name?: string | undefined
  type?: string | undefined
  size?: string | undefined
  scalingType?: string | undefined
}

export const fetchInstances = async (
  context: ResolverContext,
  environmentId: string,
  page = 1,
  filters: InstanceFilters = {},
): Promise<Page<Instance>> => {
  const { data } = await context.client.GET('/environments/{environment}/instances', {
    params: {
      path: { environment: environmentId },
      query: {
        include: ['environment', 'backgroundProcesses'],
        ...pageQuery(page),
        ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
        ...(filters.type === undefined ? {} : { 'filter[type]': filters.type }),
        ...(filters.size === undefined ? {} : { 'filter[size]': filters.size }),
        ...(filters.scalingType === undefined
          ? {}
          : { 'filter[scaling_type]': filters.scalingType }),
      },
    },
  })

  return toPage(data, (resource) => InstanceModel.fromResource(resource, data?.included))
}

const fetchOne = (context: ResolverContext, id: string): Promise<Instance | null> =>
  nullIfNotFound(async () => {
    // `instance:update` reads Octane and scale-to-zero off the environment, so it is side-loaded.
    const { data } = await context.client.GET('/instances/{instance}', {
      params: {
        path: { instance: id },
        query: { include: ['environment', 'backgroundProcesses'] },
      },
    })

    return data === undefined ? null : InstanceModel.fromResource(data.data, data.included)
  })

/** How a instance reads in a table — the list command and the picker share it. */
export const INSTANCE_COLUMNS = {
  headers: ['ID', 'Name', 'Type', 'Size', 'Replicas', 'Scheduler'],
  row: (instance: Instance) => [
    instance.id,
    instance.name,
    instance.type,
    instance.size,
    replicaRange(instance),
    instance.usesScheduler ? 'Yes' : 'No',
  ],
}

export function resolveInstance(
  context: ResolverContext,
  identifier?: string,
  options: {
    environment?: Environment | string | undefined
    /** Narrows what can be picked — managed queues, for one. */
    type?: string | undefined
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<Instance> {
  const scope = memoize(async (): Promise<typeof options.environment & object> =>
    typeof options.environment === 'object' && options.environment !== null
      ? options.environment
      : resolveEnvironment(context, options.environment),
  )

  return resolver<Instance>({
    label: 'Instance',
    listCommand: 'instance:list',
    isId: (candidate) => candidate.startsWith(ID_PREFIX.instance),
    id: (instance) => instance.id,
    name: (instance) => instance.name,
    fetchOne,
    scope,
    // The type goes to the API too: narrowed after the fact, a page of a hundred app instances
    // would arrive with no managed queue in it and read as there being none.
    fetchPage: async (inner, page, name) =>
      fetchInstances(inner, (await scope()).id, page, { name, type: options.type }),
    filtersByName: true,
    columns: INSTANCE_COLUMNS,
  })(context, identifier, { announce: options.announce })
}
