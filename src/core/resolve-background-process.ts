import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { BackgroundProcessModel } from '../models/background-process.js'
import type { BackgroundProcess, Environment, Instance } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolveInstance } from './resolve-instance.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'
import { truncate } from '@laravel/baton/utils'
import { memoize } from './memoize.js'

export const fetchBackgroundProcesses = async (
  context: ResolverContext,
  instanceId: string,
  page = 1,
): Promise<Page<BackgroundProcess>> => {
  const { data } = await context.client.GET('/instances/{instance}/background-processes', {
    params: {
      path: { instance: instanceId },
      query: { include: ['instance'], ...pageQuery(page) },
    },
  })

  return toPage(data, (resource) => BackgroundProcessModel.fromResource(resource))
}

/** How a backgroundprocess reads in a table — the list command and the picker share it. */
export const BACKGROUND_PROCESS_COLUMNS = {
  headers: ['ID', 'Command', 'Type', 'Processes'],
  row: (process: BackgroundProcess) => [
    process.id,
    truncate(process.command, 25),
    process.type,
    String(process.processes),
  ],
}

/** A background process belongs to an instance, which belongs to an environment. */
export function resolveBackgroundProcess(
  context: ResolverContext,
  identifier?: string,
  options: {
    instance?: Instance | string | undefined
    environment?: Environment | undefined
    /** A re-fetch after a write; do not announce it twice. */
    announce?: boolean | undefined
  } = {},
): Promise<BackgroundProcess> {
  const scope = memoize(async (): Promise<typeof options.instance & object> =>
    typeof options.instance === 'object' && options.instance !== null
      ? options.instance
      : resolveInstance(context, options.instance, { environment: options.environment }),
  )

  return resolver<BackgroundProcess>({
    label: 'Background process',
    listCommand: 'background-process:list',
    words: {
      plural: 'background processes',
      identifier: 'background process ID',
      available: 'processes',
    },
    isId: (candidate) => candidate.startsWith(ID_PREFIX.backgroundProcess),
    id: (process) => process.id,
    // They have no name of their own, so the command they run stands in for one.
    name: (process) => process.command,
    fetchOne: async (inner, id) => {
      return nullIfNotFound(async () => {
        const { data } = await inner.client.GET('/background-processes/{backgroundProcess}', {
          params: { path: { backgroundProcess: id }, query: { include: ['instance'] } },
        })

        return data === undefined ? null : BackgroundProcessModel.fromResource(data.data)
      })
    },
    scope,
    fetchPage: async (inner, page) => fetchBackgroundProcesses(inner, (await scope()).id, page),
    columns: BACKGROUND_PROCESS_COLUMNS,
  })(context, identifier, { announce: options.announce })
}
