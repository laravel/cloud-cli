import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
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

    this.respond(process)

    ui.details([
      { label: 'Command', value: process.command },
      { label: 'ID', value: process.id },
      { label: 'Type', value: process.type },
      { label: 'Processes', value: String(process.processes) },
      { label: 'Strategy Type', value: process.strategyType },
      { label: 'Strategy Threshold', value: number(process.strategyThreshold) },
      { label: 'Connection', value: process.connection },
      { label: 'Queue', value: process.queue },
      { label: 'Tries', value: number(process.tries) },
      { label: 'Backoff', value: number(process.backoff) },
      { label: 'Sleep', value: number(process.sleep) },
      { label: 'Rest', value: number(process.rest) },
      { label: 'Timeout', value: number(process.timeout) },
      {
        label: 'Force (maintenance mode)',
        value: process.force === null ? '—' : process.force ? 'Yes' : 'No',
      },
      { label: 'Created At', value: timestamp(process.createdAt) },
    ])
  }
}
