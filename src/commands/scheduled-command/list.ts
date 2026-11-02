import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { resolveInstance } from '../../core/resolve-instance.js'
import {
  fetchScheduledCommands,
  SCHEDULED_COMMAND_COLUMNS,
} from '../../core/resolve-scheduled-command.js'
import { ScheduledCommandModel } from '../../models/scheduled-command.js'

export default class ScheduledCommandList extends CloudCommand {
  static override description = 'List all scheduled commands for an instance'

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = cli('scheduled-command:list', 'scheduled-command:list inst-… --json')

  static override flags = { ...listFlags }

  static override jsonModel = ScheduledCommandModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ScheduledCommandList)
    const { ui, context } = await this.begin('Scheduled Commands', flags)
    const instance = await resolveInstance(context, args.instance)

    await this.browse(ui, (page) => fetchScheduledCommands(context, instance.id, page), {
      label: 'Scheduled command',
      fetching: 'Fetching scheduled commands...',
      empty: 'No scheduled commands found.',
      id: (scheduled) => scheduled.id,
      columns: SCHEDULED_COMMAND_COLUMNS,
      opens: 'scheduled-command:get',
    })
  }
}
