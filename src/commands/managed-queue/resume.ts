import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { actOnQueue } from '../../core/queue-action.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { InstanceModel } from '../../models/instance.js'

export default class ManagedQueueResume extends CloudCommand {
  static override description = 'Resume a managed queue'

  static override aliases = ['queue:resume']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = [
    '<%= config.bin %> managed-queue:resume',
    '<%= config.bin %> managed-queue:resume inst-…',
  ]

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueueResume)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Resuming Managed Queue')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    const updated = await ui.spin('Resuming managed queue...', () =>
      actOnQueue(client, '/instances/{instance}/resume', instance.id),
    )

    this.emitJsonAndExit(updated)

    ui.success(`Managed queue '${instance.name}' resumed`)
    ui.outro()
  }
}
