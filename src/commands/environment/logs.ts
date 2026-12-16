import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { oneOf } from '../../api/requests.js'
import { CloudError } from '../../core/errors.js'
import {
  fetchBack,
  fetchLogs,
  LOG_TYPES,
  since,
  type LogFilters,
} from '../../core/environment-logs.js'
import { dateTime } from '../../core/format.js'
import { resolveApplication } from '../../core/resolvers.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { timeWindow } from '../../core/time-window.js'
import { EnvironmentLogModel } from '../../models/environment-log.js'
import type { EnvironmentLog, Environment } from '../../models/types.js'
import { cloud } from '../../core/laravel-cli.js'

/** How often a tail asks for more. */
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
    'environment:logs my-app production --from=2026-09-16T08:00:00Z --to=2026-09-16T09:00:00Z --cursor=…',
  )

  static override flags = {
    from: Flags.string({ description: 'Start of the window: a timestamp, or how far back (2h)' }),
    to: Flags.string({ description: 'End of the window: a timestamp, or how far back (30m)' }),
    days: Flags.integer({ description: 'Number of days to fetch logs' }),
    hours: Flags.integer({ description: 'Number of hours to fetch logs' }),
    minutes: Flags.integer({ description: 'Number of minutes to fetch logs' }),
    tail: Flags.integer({ description: 'Number of lines to show from the end', min: 1 }),
    live: Flags.boolean({ description: 'Keep watching for new logs' }),
    type: Flags.string({ description: `Log type (${LOG_TYPES.join(', ')})` }),
    query: Flags.string({ description: 'Only show logs containing this text' }),
    'case-sensitive': Flags.boolean({ description: 'Match --query case-sensitively' }),
    'whole-word': Flags.boolean({ description: 'Match --query as a whole word' }),
    instance: Flags.string({
      description: 'Only show logs from this instance ID (repeatable)',
      multiple: true,
    }),
    cursor: Flags.string({
      description: 'Cursor from a previous run, to fetch the older logs before it',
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

    const query = {
      ...window,
      ...filters,
      ...(flags.cursor === undefined ? {} : { cursor: flags.cursor }),
    }

    // `--tail` is the last N however many pages that takes, and is not itself a page, so it hands
    // back no cursor: one pointing past the page would skip whatever the tail left off.
    const first =
      flags.tail === undefined
        ? await ui.spin('Fetching logs...', () => fetchLogs(context, environment.id, query))
        : {
            logs: (
              await ui.spin('Fetching logs...', () =>
                fetchBack(context, environment.id, query, flags.tail),
              )
            ).slice(-(flags.tail ?? 0)),
            cursor: null,
          }

    const found = first.logs

    if (found.length === 0 && flags.live !== true) {
      // Exits 0 on a JSON run: a quiet window is not a failed command, and only a human sees the
      // non-zero code below.
      this.respond({ logs: [], cursor: first.cursor })

      ui.warning('No logs found.')

      return this.exit(1)
    }

    this.respond({ logs: found, cursor: first.cursor })

    ui.logs(found)

    if (flags.live !== true) {
      if (first.cursor !== null) {
        ui.info(
          `Older logs may exist. Fetch them with \`${nextPage(application.id, environment.id, window, first.cursor, flags)}\`.`,
        )
      }

      return
    }

    await this.tail(context, environment, found, window.to, filters)
  }

  /**
   * Polls a window that starts at the newest entry shown, never with a cursor: the cursor only
   * reaches back. Each poll walks back through its own window, so a burst of more than a page
   * between polls still arrives whole.
   */
  protected async tail(
    context: ResolverContext,
    environment: Environment,
    shown: readonly EnvironmentLog[],
    to: Date,
    filters: LogFilters,
  ): Promise<void> {
    const seen = since(shown, to)

    await context.ui.logTail({
      everyMs: EVERY_MS,
      continues: shown.length > 0,
      poll: async (): Promise<readonly EnvironmentLog[]> =>
        seen.fresh(
          await fetchBack(context, environment.id, {
            ...filters,
            from: seen.from(),
            to: new Date(),
          }),
        ),
    })
  }
}

/**
 * The same run, one page on. The default window moves with the clock, so the command pins it to
 * this run's, and every filter rides along.
 */
function nextPage(
  applicationId: string,
  environmentId: string,
  window: { from: Date; to: Date },
  cursor: string,
  flags: {
    type?: string | undefined
    query?: string | undefined
    'case-sensitive'?: boolean | undefined
    'whole-word'?: boolean | undefined
    instance?: string[] | undefined
  },
): string {
  const options = [
    `--from=${window.from.toISOString()}`,
    `--to=${window.to.toISOString()}`,
    `--cursor=${shellValue(cursor)}`,
    ...(flags.type === undefined ? [] : [`--type=${shellValue(flags.type)}`]),
    ...(flags.query === undefined || flags.query === ''
      ? []
      : [`--query=${shellValue(flags.query)}`]),
    ...(flags['case-sensitive'] === true ? ['--case-sensitive'] : []),
    ...(flags['whole-word'] === true ? ['--whole-word'] : []),
    ...(flags.instance ?? []).map((instance) => `--instance=${shellValue(instance)}`),
  ]

  return [`${cloud()} environment:logs`, applicationId, environmentId, ...options].join(' ')
}

/** Quoted only when the shell would read it differently, so the usual cursor stays copyable. */
const shellValue = (value: string): string =>
  /^[\w.:+/=-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`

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
