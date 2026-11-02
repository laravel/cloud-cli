import { Args, Flags } from '@oclif/core'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { cli } from '@laravel/baton/oclif'
import { resolveScheduledCommand, SCHEDULE_HINT } from '../../core/resolve-scheduled-command.js'
import { ScheduledCommandModel } from '../../models/scheduled-command.js'
import type { ScheduledCommand } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type Body = RequestBody<'/scheduled-commands/{scheduledCommand}', 'patch'>

type Field = {
  key: 'command' | 'schedule' | 'name'
  label: string
  was: (scheduled: ScheduledCommand) => string | null
  ask: (ui: Ui, scheduled: ScheduledCommand, current: string | undefined) => Promise<string>
  write: (body: Body, value: string) => void
}

const FIELDS: readonly Field[] = [
  {
    key: 'command',
    label: 'Command',
    was: (scheduled) => scheduled.command,
    ask: (ui, scheduled, current) =>
      ui.text({ label: 'Command', defaultValue: current ?? scheduled.command, required: true }),
    write: (body, value) => {
      body.command = value
    },
  },
  {
    key: 'schedule',
    label: 'Schedule',
    was: (scheduled) => scheduled.schedule,
    ask: (ui, scheduled, current) =>
      ui.text({
        label: 'Schedule',
        defaultValue: current ?? scheduled.schedule,
        required: true,
        hint: SCHEDULE_HINT,
      }),
    write: (body, value) => {
      body.schedule = value
    },
  },
  {
    key: 'name',
    label: 'Name',
    was: (scheduled) => scheduled.name,
    ask: (ui, scheduled, current) =>
      ui.text({ label: 'Name', defaultValue: current ?? scheduled.name ?? '' }),
    // Sent as typed, an empty one included: a null in a body never clears a field.
    write: (body, value) => {
      body.name = value
    },
  },
]

export default class ScheduledCommandUpdate extends CloudCommand {
  static override description = 'Update a scheduled command'

  static override args = {
    'scheduled-command': Args.string({ description: 'The scheduled command ID' }),
  }

  static override examples = cli(
    'scheduled-command:update',
    'scheduled-command:update schcmd-… --schedule="*/15 * * * *"',
  )

  static override flags = {
    command: Flags.string({ description: 'The command to run' }),
    schedule: Flags.string({
      description: 'A five-field cron expression, evaluated in UTC (e.g. "0 0 * * *" or @daily)',
    }),
    name: Flags.string({ description: 'A friendly name for the scheduled command' }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = ScheduledCommandModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ScheduledCommandUpdate)
    const { ui, client, context } = await this.begin('Update Scheduled Command', flags)

    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const scheduled = await resolveScheduledCommand(context, args['scheduled-command'])

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.key]

      if (typeof passed === 'string') {
        ui.change(field.label, field.was(scheduled), passed)
      }
    }

    await this.confirmUpdate(ui, 'scheduled command', fromFlags)

    const updated = await form.submit(async () => {
      const body: Body = {}

      for (const field of changing) {
        field.write(
          body,
          await form.field<string>(field.key, {
            prompt: (current) => field.ask(ui, scheduled, current),
          }),
        )
      }

      return ui.spin('Updating scheduled command...', async () => {
        const { data } = await client.PATCH('/scheduled-commands/{scheduledCommand}', {
          params: { path: { scheduledCommand: scheduled.id } },
          body,
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the updated scheduled command.')
        }

        const result = ScheduledCommandModel.fromResource(data.data)

        // A write takes no `include`, so the instance comes from what was resolved.
        return { ...result, instanceId: result.instanceId ?? scheduled.instanceId }
      })
    })

    this.respond(updated)

    ui.success(`Scheduled command \`${updated.command}\` updated.`)
  }
}
