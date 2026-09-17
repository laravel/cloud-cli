import { InstanceModel } from '../models/instance.js'
import type { Environment, Instance } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolveEnvironment } from './resolve-environment.js'
import type { ResolverContext } from './resolvers.js'
import { resolver } from './resolve.js'
import { replicaRange } from '../models/instance.js'
import { memoize } from './memoize.js'

export const fetchInstances = async (
  context: ResolverContext,
  environmentId: string,
): Promise<Instance[]> => {
  const { data } = await context.client.GET('/environments/{environment}/instances', {
    params: {
      path: { environment: environmentId },
      query: { include: ['environment', 'backgroundProcesses'] },
    },
  })

  return (data?.data ?? []).map((resource) => InstanceModel.fromResource(resource, data?.included))
}

const fetchOne = async (context: ResolverContext, id: string): Promise<Instance | null> => {
  const { CloudApiError } = await import('../api/errors.js')

  try {
    // `instance:update` reads Octane and scale-to-zero off the environment, so it is side-loaded.
    const { data } = await context.client.GET('/instances/{instance}', {
      params: {
        path: { instance: id },
        query: { include: ['environment', 'backgroundProcesses'] },
      },
    })

    return data === undefined ? null : InstanceModel.fromResource(data.data, data.included)
  } catch (error) {
    if (error instanceof CloudApiError && error.isNotFound) {
      return null
    }

    throw error
  }
}

/** How a instance reads in a table — the list command and the picker share it. */
export const INSTANCE_COLUMNS = {
  headers: ['ID', 'Name', 'Type', 'Size', 'Replicas', 'Scheduler'],
  row: (instance: Instance) => [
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
    fetchAll: async (inner) => {
      const environment = await scope()

      const instances = await fetchInstances(inner, environment.id)

      return options.type === undefined
        ? instances
        : instances.filter((instance) => instance.type === options.type)
    },
    columns: INSTANCE_COLUMNS,
  })(context, identifier, { announce: options.announce })
}
