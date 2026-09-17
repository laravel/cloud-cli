import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { actOnQueue } from '../../core/queue-action.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { InstanceModel } from '../../models/instance.js'

export default class ManagedQueuePurge extends CloudCommand {
  static override description = 'Purge all messages from a managed queue'

  static override aliases = ['queue:purge']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = cli('managed-queue:purge', 'managed-queue:purge inst-… --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueuePurge)
    const { ui, client, context } = await this.begin('Purge Managed Queue', flags)
    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    await this.confirmDestructive(ui, `Purge all messages from managed queue \`${instance.name}\`?`)

    const updated = await ui.spin('Purging managed queue...', () =>
      actOnQueue(client, '/instances/{instance}/purge', instance.id),
    )

    this.emitJsonAndExit(updated)

    ui.success(`Managed queue \`${instance.name}\` purged.`)
  }
}
