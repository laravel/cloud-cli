import { nullIfNotFound } from '../api/errors.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../api/pages.js'
import { ScheduledCommandModel } from '../models/scheduled-command.js'
import type { Environment, Instance, ScheduledCommand } from '../models/types.js'
import { ID_PREFIX } from './id-prefixes.js'
import { resolveInstance } from './resolve-instance.js'
import { resolver } from './resolve.js'
import type { ResolverContext } from './resolvers.js'
import { truncate } from '@laravel/baton/utils'
import { memoize } from './memoize.js'

export const fetchScheduledCommands = async (
  context: ResolverContext,
  instanceId: string,
  page = 1,
): Promise<Page<ScheduledCommand>> => {
  const { data } = await context.client.GET('/instances/{instance}/scheduled-commands', {
    params: {
      path: { instance: instanceId },
      query: { include: ['instance'], ...pageQuery(page) },
    },
  })

  return toPage(data, (resource) => ScheduledCommandModel.fromResource(resource))
}

export const fetchScheduledCommand = (
  context: ResolverContext,
  id: string,
): Promise<ScheduledCommand | null> =>
  nullIfNotFound(async () => {
    const { data } = await context.client.GET('/scheduled-commands/{scheduledCommand}', {
      params: { path: { scheduledCommand: id }, query: { include: ['instance'] } },
    })

    return data === undefined ? null : ScheduledCommandModel.fromResource(data.data)
  })

/** How a scheduled command reads in a table — the list command and the picker share it. */
export const SCHEDULED_COMMAND_COLUMNS = {
  headers: ['ID', 'Command', 'Schedule', 'Name'],
  row: (scheduled: ScheduledCommand) => [
    scheduled.id,
    truncate(scheduled.command, 40),
    scheduled.schedule,
    scheduled.name ?? '—',
  ],
}

/** A scheduled command belongs to an instance, which belongs to an environment. */
export function resolveScheduledCommand(
  context: ResolverContext,
  identifier?: string,
  options: {
    instance?: Instance | string | undefined
    environment?: Environment | undefined
    announce?: boolean | undefined
  } = {},
): Promise<ScheduledCommand> {
  const scope = memoize(async (): Promise<Instance> =>
    typeof options.instance === 'object'
      ? options.instance
      : resolveInstance(context, options.instance, { environment: options.environment }),
  )

  return resolver<ScheduledCommand>({
    label: 'Scheduled command',
    listCommand: 'scheduled-command:list',
    words: { identifier: 'scheduled command ID or command' },
    isId: (candidate) => candidate.startsWith(ID_PREFIX.scheduledCommand),
    id: (scheduled) => scheduled.id,
    // The API allows each command once per instance, so the command is what tells them apart.
    name: (scheduled) => scheduled.command,
    fetchOne: fetchScheduledCommand,
    scope,
    fetchPage: async (inner, page) => fetchScheduledCommands(inner, (await scope()).id, page),
    columns: SCHEDULED_COMMAND_COLUMNS,
  })(context, identifier, { announce: options.announce })
}

export const SCHEDULE_HINT =
  'A five-field cron expression, evaluated in UTC. @hourly, @daily, @midnight, @weekly, @monthly, @yearly and @annually also work.'
