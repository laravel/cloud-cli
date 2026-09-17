import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { actOnQueue } from '../../core/queue-action.js'
import { resolveInstance } from '../../core/resolve-instance.js'
import { InstanceModel } from '../../models/instance.js'

export default class ManagedQueueSetDefault extends CloudCommand {
  static override description = 'Set a managed queue as the default'

  static override aliases = ['queue:set-default']

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = cli('managed-queue:set-default', 'managed-queue:set-default inst-…')

  static override jsonModel = InstanceModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ManagedQueueSetDefault)
    const { ui, client, context } = await this.begin('Set Default Managed Queue', flags)
    const instance = await resolveInstance(context, args.instance, { type: 'managed_queue' })

    const updated = await ui.spin('Setting default managed queue...', () =>
      actOnQueue(client, '/instances/{instance}/default', instance.id),
    )

    this.emitJsonAndExit(updated)

    ui.success(`Managed queue \`${instance.name}\` set as default.`)
  }
}
