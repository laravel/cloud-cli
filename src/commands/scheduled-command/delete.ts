import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveScheduledCommand } from '../../core/resolve-scheduled-command.js'

export default class ScheduledCommandDelete extends CloudCommand {
  static override description = 'Delete a scheduled command'

  static override args = {
    'scheduled-command': Args.string({ description: 'The scheduled command ID' }),
  }

  static override examples = cli('scheduled-command:delete', 'scheduled-command:delete --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ScheduledCommandDelete)
    const { ui, client, context } = await this.begin('Delete Scheduled Command', flags)

    const scheduled = await resolveScheduledCommand(context, args['scheduled-command'])

    await this.destroy(
      ui,
      {
        confirm: `Delete scheduled command \`${scheduled.command}\`?`,
        spinner: 'Deleting scheduled command...',
        json: 'Scheduled command deleted.',
        done: `Scheduled command \`${scheduled.command}\` deleted.`,
      },
      async () => {
        await client.DELETE('/scheduled-commands/{scheduledCommand}', {
          params: { path: { scheduledCommand: scheduled.id } },
        })
      },
    )
  }
}
