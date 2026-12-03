import { nullIfNotFound } from '../api/errors.js'
import type { CommandStatus } from '../api/requests.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { CommandModel } from '../models/command.js'
import type { Command, Environment } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolveEnvironment } from './resolve-environment.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'
import { memoize } from './memoize.js'

export type CommandFilters = { command?: string | undefined; status?: CommandStatus | undefined }

export const fetchCommands = async (
  context: ResolverContext,
  environmentId: string,
  page = 1,
  filters: CommandFilters = {},
): Promise<Page<Command>> => {
  const { data } = await context.client.GET('/environments/{environment}/commands', {
    params: {
      path: { environment: environmentId },
      query: {
        include: ['environment', 'deployment', 'initiator'],
        ...pageQuery(page),
        ...(filters.command === undefined ? {} : { 'filter[command]': filters.command }),
        ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
      },
    },
  })

  return toPage(data, (resource) => CommandModel.fromResource(resource))
}

/** Null on a 404, so a command that has gone reads as absent rather than as a failure. */
export async function fetchCommand(context: ResolverContext, id: string): Promise<Command | null> {
  return nullIfNotFound(async () => {
    const { data } = await context.client.GET('/commands/{command}', {
      params: {
        path: { command: id },
        query: { include: ['environment', 'deployment', 'initiator'] },
      },
    })

    return data === undefined ? null : CommandModel.fromResource(data.data)
  })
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
  const scope = memoize(async (): Promise<typeof options.environment & object> =>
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
    fetchOne: (inner, id) => fetchCommand(inner, id),
    scope,
    fetchPage: async (inner, page, code) =>
      fetchCommands(inner, (await scope()).id, page, { command: code }),
    // What stands in for a name is what was run, and that is what `filter[command]` matches.
    filtersByName: true,
  })(context, identifier, { announce: options.announce })
}
