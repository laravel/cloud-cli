import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveInstance } from '../../core/resolve-instance.js'

export default class InstanceDelete extends CloudCommand {
  static override description = 'Delete an instance'

  static override args = {
    instance: Args.string({ description: 'The instance ID' }),
  }

  static override examples = [
    '<%= config.bin %> instance:delete',
    '<%= config.bin %> instance:delete --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(InstanceDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Deleting Instance')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const instance = await resolveInstance(context, args.instance)

    await this.destroy(
      ui,
      {
        confirm: `Delete instance '${instance.name}'?`,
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
