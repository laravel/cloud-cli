import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { oneOf } from '../../api/requests.js'
import { CloudError } from '../../core/errors.js'
import { fetchLogs, LOG_TYPES, type LogFilters } from '../../core/environment-logs.js'
import { dateTime } from '../../core/format.js'
import { resolveApplication } from '../../core/resolvers.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { timeWindow } from '../../core/time-window.js'
import { EnvironmentLogModel } from '../../models/environment-log.js'
import type { EnvironmentLog, Environment } from '../../models/types.js'

/**
 * How often a tail asks for more.
 *
 * Walking a `from`/`to` window forward has to be slow, because every boundary is a chance to
 * duplicate or drop a line. Following the cursor has no boundary to trip over, so this can be as
 * often as is useful to watch.
 */
const EVERY_MS = 3000

export default class EnvironmentLogs extends CloudCommand {
  static override description = 'View environment logs'

  static override aliases = ['env:logs']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name or ID of the environment' }),
  }

  static override examples = cli(
    'environment:logs',
    'environment:logs my-app production --hours=2',
    'environment:logs --from=30m --live',
    'environment:logs --tail=50 --json',
    'environment:logs --type=application --query="payment failed"',
  )

  static override flags = {
    from: Flags.string({ description: 'Start of the window: a timestamp, or how far back (2h)' }),
    to: Flags.string({ description: 'End of the window: a timestamp, or how far back (30m)' }),
    days: Flags.integer({ description: 'Number of days to fetch logs' }),
    hours: Flags.integer({ description: 'Number of hours to fetch logs' }),
    minutes: Flags.integer({ description: 'Number of minutes to fetch logs' }),
    tail: Flags.integer({ description: 'Number of lines to show from the end' }),
    live: Flags.boolean({ description: 'Keep watching for new logs' }),
    type: Flags.string({ description: `Log type (${LOG_TYPES.join(', ')})` }),
    query: Flags.string({ description: 'Only show logs containing this text' }),
    'case-sensitive': Flags.boolean({ description: 'Match --query case-sensitively' }),
    'whole-word': Flags.boolean({ description: 'Match --query as a whole word' }),
    instance: Flags.string({
      description: 'Only show logs from this instance ID (repeatable)',
      multiple: true,
    }),
  }

  static override jsonModel = EnvironmentLogModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentLogs)
    const filters = filtersFrom(flags)
    const { ui, context } = await this.begin('Environment Logs', flags)
    const application = await resolveApplication(context, args.application)
    const environment = await resolveEnvironment(context, args.environment, { application })

    const window = timeWindow(flags)

    ui.info(
      flags.to === undefined
        ? `Fetching logs since ${dateTime(window.from.toISOString())}.`
        : `Fetching logs between ${dateTime(window.from.toISOString())} and ${dateTime(window.to.toISOString())}.`,
    )

    const first = await ui.spin('Fetching logs...', () =>
      fetchLogs(context, environment.id, { ...window, ...filters }),
    )

    const found = flags.tail === undefined ? first.logs : first.logs.slice(-flags.tail)

    if (found.length === 0 && flags.live !== true) {
      // Two shapes kept for the `--json` contract. The payload is `{"logs": []}` where a window
      // with something in it is a bare array, which is inconsistent and is what a script already
      // reads. And this exits 0 on a JSON run: a quiet window is not a failed command, and only a
      // human sees the non-zero code below.
      this.respond({ logs: [] })

      ui.warning('No logs found.')

      return this.exit(1)
    }

    this.respond(found)

    ui.logs(found)

    if (flags.live !== true) {
      return
    }

    await this.tail(context, environment, first.cursor, window.to, filters, found.length > 0)
  }

  /**
   * Follows `meta.cursor` rather than walking the window forward.
   *
   * Setting `from = to` after each pass makes every boundary a chance to see a line twice or miss
   * one — what `from` and `to` are inclusive of is the API's business and nothing here knows. The
   * cursor is the API's own answer to "what have I already given you".
   */
  protected async tail(
    context: ResolverContext,
    environment: Environment,
    cursor: string | null,
    from: Date,
    filters: LogFilters,
    continues: boolean,
  ): Promise<void> {
    let next = cursor

    await context.ui.logTail({
      everyMs: EVERY_MS,
      continues,
      poll: async (): Promise<readonly EnvironmentLog[]> => {
        const page = await fetchLogs(context, environment.id, {
          ...filters,
          from,
          to: new Date(),
          ...(next === null ? {} : { cursor: next }),
        })

        next = page.cursor ?? next

        return page.logs
      },
    })
  }
}

/** Checked before anything is fetched, so a mistyped type costs no request. */
function filtersFrom(flags: {
  type?: string | undefined
  query?: string | undefined
  'case-sensitive'?: boolean | undefined
  'whole-word'?: boolean | undefined
  instance?: string[] | undefined
}): LogFilters {
  const type = flags.type === undefined ? undefined : oneOf(LOG_TYPES, flags.type)

  if (flags.type !== undefined && type === undefined) {
    throw new CloudError(`Unknown --type [${flags.type}]. Use one of: ${LOG_TYPES.join(', ')}.`, {
      code: 'invalid_usage',
    })
  }

  return {
    type,
    query: flags.query,
    caseSensitive: flags['case-sensitive'],
    wholeWord: flags['whole-word'],
    instances: flags.instance,
  }
}
