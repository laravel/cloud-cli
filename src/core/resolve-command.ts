import { CommandModel } from '../models/command.js'
import type { Command, Environment } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolveEnvironment } from './resolve-environment.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'
import { memoise } from './memoise.js'

export const fetchCommands = async (
  context: ResolverContext,
  environmentId: string,
): Promise<Command[]> => {
  const { data } = await context.client.GET('/environments/{environment}/commands', {
    params: {
      path: { environment: environmentId },
      query: { include: ['environment', 'deployment', 'initiator'] },
    },
  })

  return (data?.data ?? []).map((resource) => CommandModel.fromResource(resource))
}

export function resolveCommand(
  context: ResolverContext,
  identifier?: string,
  options: {
    environment?: Environment | string | undefined
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<Command> {
  const scope = memoise(async (): Promise<typeof options.environment & object> =>
    typeof options.environment === 'object' && options.environment !== null
      ? options.environment
      : resolveEnvironment(context, options.environment),
  )

  return resolver<Command>({
    label: 'Command',
    listCommand: 'command:list',
    words: { identifier: 'command ID' },
    isId: (candidate) => candidate.startsWith(ID_PREFIX.command),
    id: (item) => item.id,
    // They have no name of their own, so what was run stands in for one.
    name: (item) => item.code,
    fetchOne: async (inner, id) => {
      const { CloudApiError } = await import('../api/errors.js')

      try {
        const { data } = await inner.client.GET('/commands/{command}', {
          params: {
            path: { command: id },
            query: { include: ['environment', 'deployment', 'initiator'] },
          },
        })

        return data === undefined ? null : CommandModel.fromResource(data.data)
      } catch (error) {
        if (error instanceof CloudApiError && error.isNotFound) {
          return null
        }

        throw error
      }
    },
    scope,
    fetchAll: async (inner) => {
      const environment = await scope()

      return fetchCommands(inner, environment.id)
    },
  })(context, identifier, { announce: options.announce })
}
