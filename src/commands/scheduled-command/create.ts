import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { SCHEDULE_HINT } from '../../core/resolve-scheduled-command.js'
import { ScheduledCommandModel } from '../../models/scheduled-command.js'

export default class ScheduledCommandCreate extends CloudCommand {
  static override description = 'Create a new scheduled command'

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = cli(
    'scheduled-command:create',
    'scheduled-command:create inst-… --command="php artisan model:prune" --schedule=@daily',
    `scheduled-command:create inst-… --command="bundle exec bin/rails runner 'CleanupJob.perform_now'" --schedule=@hourly`,
  )

  static override flags = {
    command: Flags.string({ description: 'The command to run' }),
    schedule: Flags.string({
      description: 'A five-field cron expression, evaluated in UTC (e.g. "0 0 * * *" or @daily)',
    }),
    name: Flags.string({ description: 'A friendly name for the scheduled command' }),
  }

  static override jsonModel = ScheduledCommandModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ScheduledCommandCreate)
    const { ui, client, context } = await this.begin('Create Scheduled Command', flags)

    const form = this.form(ui, { flags, args })

    const instance = await resolveInstance(context, args.instance)

    const scheduled = await form.submit(async () => {
      const command = await form.field<string>('command', {
        prompt: (current) =>
          ui.text({ label: 'Command', defaultValue: current ?? '', required: true }),
      })

      const schedule = await form.field<string>('schedule', {
        prompt: (current) =>
          ui.text({
            label: 'Schedule',
            placeholder: '0 0 * * *',
            defaultValue: current ?? '',
            required: true,
            hint: SCHEDULE_HINT,
          }),
      })

      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', placeholder: 'Optional', defaultValue: current ?? '' }),
        fallback: () => '',
      })

      return ui.spin('Creating scheduled command...', async () => {
        const { data } = await client.POST('/instances/{instance}/scheduled-commands', {
          params: { path: { instance: instance.id } },
          body: { command, schedule, ...(name === '' ? {} : { name }) },
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created scheduled command.')
        }

        const result = ScheduledCommandModel.fromResource(data.data)

        // A write takes no `include`, so the instance comes from what was resolved.
        return { ...result, instanceId: result.instanceId ?? instance.id }
      })
    })

    this.respond(scheduled)

    ui.success(`Scheduled command \`${scheduled.command}\` created.`)
  }
}
