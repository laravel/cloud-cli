import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { timestamp } from '../../core/format.js'
import { resolveScheduledCommand } from '../../core/resolve-scheduled-command.js'
import { ScheduledCommandModel } from '../../models/scheduled-command.js'

export default class ScheduledCommandGet extends CloudCommand {
  static override description = 'Get scheduled command details'

  static override args = {
    'scheduled-command': Args.string({ description: 'The scheduled command ID' }),
  }

  static override examples = cli('scheduled-command:get', 'scheduled-command:get schcmd-… --json')

  static override jsonModel = ScheduledCommandModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ScheduledCommandGet)
    const { ui, context } = await this.begin('Scheduled Command Details', flags)

    const scheduled = await resolveScheduledCommand(context, args['scheduled-command'], {
      announce: false,
    })

    this.respond(scheduled)

    ui.details([
      { label: 'Command', value: scheduled.command },
      { label: 'ID', value: scheduled.id },
      { label: 'Name', value: scheduled.name },
      { label: 'Schedule (UTC)', value: scheduled.schedule },
      { label: 'Instance ID', value: scheduled.instanceId },
      { label: 'Created At', value: timestamp(scheduled.createdAt) },
    ])
  }
}
