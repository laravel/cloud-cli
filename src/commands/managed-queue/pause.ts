import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { actOnQueue } from '../../core/queue-action.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { InstanceModel } from '../../models/instance.js'

export default class ManagedQueuePause extends CloudCommand {
  static override description = 'Pause a managed queue'

  static override aliases = ['queue:pause']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = [
    '<%= config.bin %> managed-queue:pause',
    '<%= config.bin %> managed-queue:pause inst-… --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueuePause)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Pausing Managed Queue')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    await this.confirmDestructive(ui, `Pause managed queue '${instance.name}'?`)

    const updated = await ui.spin('Pausing managed queue...', () =>
      actOnQueue(client, '/instances/{instance}/pause', instance.id),
    )

    this.emitJsonAndExit(updated)

    ui.success(`Managed queue '${instance.name}' paused`)
    ui.outro()
  }
}
