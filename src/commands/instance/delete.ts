import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveInstance } from '../../core/resolve-instance.js'

export default class InstanceDelete extends CloudCommand {
  static override description = 'Delete an instance'

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = cli('instance:delete', 'instance:delete --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceDelete)
    const { ui, client, context } = await this.begin('Delete Instance', flags)

    const instance = await resolveInstance(context, args.instance)

    await this.destroy(
      ui,
      {
        confirm: `Delete instance \`${instance.name}\`?`,
        spinner: 'Deleting instance...',
        json: 'Instance deleted.',
        done: `Instance \`${instance.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/instances/{instance}', {
          params: { path: { instance: instance.id } },
        })
      },
    )
  }
}
