import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveBackgroundProcess } from '../../core/resolve-background-process.js'
import { BackgroundProcessModel } from '../../models/background-process.js'

const number = (value: number | null): string => (value === null ? '—' : String(value))

export default class BackgroundProcessGet extends CloudCommand {
  static override description = 'Get background process details'

  static override aliases = ['process:get']

  static override args = {
    process: Args.string({ description: 'The background process ID' }),
  }

  static override examples = [
    '<%= config.bin %> background-process:get',
    '<%= config.bin %> background-process:get process-9f02f903-… --json',
  ]

  static override jsonModel = BackgroundProcessModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(BackgroundProcessGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Background Process Details')

    const client = await this.client(ui)

    const process = await resolveBackgroundProcess(
      { client, ui, interactive: this.isInteractive },
      args.process,
      { announce: false },
    )

    this.emitJsonAndExit(process)

    ui.info(`Background Process: ${process.id}`)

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
      ['Created At', process.createdAt ?? '—'],
      ['Instance ID', process.instanceId],
    ])
  }
}
