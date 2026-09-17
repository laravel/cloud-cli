import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { fetchLogs } from '../../core/environment-logs.js'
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
 * The PHP waits ten seconds, which it has to: it re-asks for a whole `from`/`to` window each time
 * and a shorter one would mean more chances to trip over a boundary. Following the cursor has no
 * boundary to trip over, so this can be as often as is useful to watch.
 */
const EVERY_MS = 3000

export default class EnvironmentLogs extends CloudCommand {
  static override description = 'View environment logs'

  static override aliases = ['env:logs']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name or ID of the environment' }),
  }

  static override examples = [
    '<%= config.bin %> environment:logs',
    '<%= config.bin %> environment:logs my-app production --hours=2',
    '<%= config.bin %> environment:logs --from=30m --live',
    '<%= config.bin %> environment:logs --tail=50 --json',
  ]

  static override flags = {
    from: Flags.string({ description: 'Start of the window: a timestamp, or how far back (2h)' }),
    to: Flags.string({ description: 'End of the window: a timestamp, or how far back (30m)' }),
    days: Flags.integer({ description: 'Number of days to fetch logs' }),
    hours: Flags.integer({ description: 'Number of hours to fetch logs' }),
    minutes: Flags.integer({ description: 'Number of minutes to fetch logs' }),
    tail: Flags.integer({ description: 'Number of lines to show from the end' }),
    live: Flags.boolean({ description: 'Keep watching for new logs' }),
  }

  static override jsonModel = EnvironmentLogModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentLogs)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Environment Logs')

    const client = await this.client(ui)
    const context: ResolverContext = { client, ui, interactive: this.isInteractive }
    const application = await resolveApplication(context, args.application)
    const environment = await resolveEnvironment(context, args.environment, { application })

    const window = timeWindow(flags)

    ui.info(
      flags.to === undefined
        ? `Fetching logs since ${dateTime(window.from.toISOString())}.`
        : `Fetching logs between ${dateTime(window.from.toISOString())} and ${dateTime(window.to.toISOString())}.`,
    )

    const first = await ui.spin('Fetching logs...', () =>
      fetchLogs(context, environment.id, window),
    )

    const found = flags.tail === undefined ? first.logs : first.logs.slice(-flags.tail)

    if (found.length === 0 && flags.live !== true) {
      // Two quirks kept on purpose. The payload is `{"logs": []}` where a window with something
      // in it is a bare array, which is inconsistent and is what a script already sees. And this
      // exits 0: `outputJsonIfWanted` returns before the PHP reaches its own failure code, so
      // only a human ever gets the non-zero one — which here is the better behaviour anyway,
      // since a quiet window is not a failed command.
      this.emitJsonAndExit({ logs: [] })

      ui.warning('No logs found.')

      return this.exit(1)
    }

    this.emitJsonAndExit(found)

    ui.logs(found)

    if (flags.live !== true) {
      return
    }

    await this.tail(context, environment, first.cursor, window.to)
  }

  /**
   * Follows `meta.cursor` rather than walking the window forward.
   *
   * The PHP sets `from = to` after each pass, so every boundary is a chance to see a line twice or
   * miss one — what `from` and `to` are inclusive of is the API's business and nothing here knows.
   * The cursor is the API's own answer to "what have I already given you".
   */
  protected async tail(
    context: ResolverContext,
    environment: Environment,
    cursor: string | null,
    from: Date,
  ): Promise<void> {
    let next = cursor

    await context.ui.logTail({
      everyMs: EVERY_MS,
      poll: async (): Promise<readonly EnvironmentLog[]> => {
        const page = await fetchLogs(context, environment.id, {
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
