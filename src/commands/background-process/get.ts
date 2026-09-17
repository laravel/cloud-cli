import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveBackgroundProcess } from '../../core/resolve-background-process.js'
import { BackgroundProcessModel } from '../../models/background-process.js'
import { timestamp } from '../../core/format.js'

const number = (value: number | null): string => (value === null ? '—' : String(value))

export default class BackgroundProcessGet extends CloudCommand {
  static override description = 'Get background process details'

  static override aliases = ['process:get']

  static override args = {
    process: Args.string({ description: 'The background process ID' }),
  }

  static override examples = cli(
    'background-process:get',
    'background-process:get process-9f02f903-… --json',
  )

  static override jsonModel = BackgroundProcessModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessGet)
    const { ui, context } = await this.begin('Background Process Details', flags)

    const process = await resolveBackgroundProcess(context, args.process, { announce: false })

    this.emitJsonAndExit(process)

    ui.dataList([
      ['Command', process.command],
      ['ID', process.id],
      ['Type', process.type],
      ['Processes', String(process.processes)],
      ['Strategy Type', process.strategyType],
      ['Strategy Threshold', number(process.strategyThreshold)],
      ['Connection', process.connection],
      ['Queue', process.queue],
      ['Tries', number(process.tries)],
      ['Backoff', number(process.backoff)],
      ['Sleep', number(process.sleep)],
      ['Rest', number(process.rest)],
      ['Timeout', number(process.timeout)],
      ['Force (maintenance mode)', process.force === null ? '—' : process.force ? 'Yes' : 'No'],
      ['Created At', timestamp(process.createdAt)],
    ])
  }
}
