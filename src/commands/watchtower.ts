import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../core/cloud-command.js'
import { cli } from '../core/examples.js'
import { duration } from '../core/format.js'
import { PERIOD_FLAG, periodQuery } from '../core/metrics.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import { resolveApplication, type ResolverContext } from '../core/resolvers.js'
import {
  emptyWatch,
  read,
  SOURCES,
  summarize,
  type Source,
  type Watch,
  type WatchOptions,
} from '../core/watchtower.js'
import { WatchtowerModel } from '../models/watchtower.js'
import type { Failure } from '../ui/components/Watchtower.js'

/** Two minutes of access logs: long enough for a rate to settle, short enough to read as now. */
const WINDOW_SECONDS = 120

export default class Watchtower extends CloudCommand {
  static override description =
    "Watch an environment's traffic, latency, capacity, deployments and spend as they happen"

  static override aliases = ['watch']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'watchtower',
    'watchtower my-app production',
    'watchtower --window=300 --probes',
    'watchtower my-app production --json',
  )

  static override flags = {
    ...PERIOD_FLAG,
    window: Flags.integer({
      description: 'Seconds of access logs to work out live traffic from',
      default: WINDOW_SECONDS,
      min: 30,
    }),
    probes: Flags.boolean({ description: 'Count health checks as traffic', default: false }),
  }

  static override jsonModel = WatchtowerModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Watchtower)
    const { ui, context } = await this.begin('Watchtower', flags)

    // Checked before anything is fetched, so a mistyped period costs nothing.
    periodQuery(flags.period)

    const application = await resolveApplication(context, args.application)
    const environment = await resolveEnvironment(context, args.environment, { application })

    const options: WatchOptions = {
      windowSeconds: flags.window,
      includeProbes: flags.probes,
      period: flags.period,
    }

    const { watch, failed } = await ui.spin('Fetching environment...', () =>
      look(context, emptyWatch(application, environment), options, this.jsonEnabled()),
    )

    this.emitJsonAndExit(summarize(watch, options))

    const started = Date.now()

    await ui.watchtower({
      initial: watch,
      read: (source, current) => read(context, source, current, options),
      windowSeconds: options.windowSeconds,
      includeProbes: options.includeProbes,
      failed,
    })

    ui.success(
      `Environment \`${environment.name}\` watched for ${duration((Date.now() - started) / 1000)}.`,
    )
  }
}

/**
 * Every source once, so the first frame is whole rather than filling in panel by panel.
 *
 * Failed jobs go last because they are counted per queue, and the queues are one of the other
 * answers. A JSON run is one look and the payload is the whole of it, so a source that cannot be
 * read fails the run; a person gets the screen with that panel empty and the footer saying why,
 * and the source keeps being asked on its own clock.
 */
async function look(
  context: ResolverContext,
  initial: Watch,
  options: WatchOptions,
  strict: boolean,
): Promise<{ watch: Watch; failed: Failure | null }> {
  let watch = initial
  let failed: Failure | null = null

  const take = async (sources: readonly Source[]): Promise<void> => {
    const answers = await Promise.allSettled(
      sources.map((source) => read(context, source, watch, options)),
    )

    answers.forEach((answer, index) => {
      const source = sources[index] as Source

      if (answer.status === 'fulfilled') {
        watch = { ...watch, ...answer.value }

        return
      }

      if (strict) {
        throw answer.reason
      }

      failed = {
        source,
        message: answer.reason instanceof Error ? answer.reason.message : String(answer.reason),
      }
    })
  }

  await take(SOURCES.filter((source) => source !== 'failedJobs'))
  await take(['failedJobs'])

  return { watch, failed }
}
