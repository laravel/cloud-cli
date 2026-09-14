import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveSecret } from '../../core/resolve-secret.js'

export default class SecretDelete extends CloudCommand {
  static override description = 'Delete a secret'

  static override args = {
    secret: Args.string({ description: 'The secret ID' }),
  }

  static override examples = [
    '<%= config.bin %> secret:delete',
    '<%= config.bin %> secret:delete --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(SecretDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Deleting Secret')

    const context = { client, ui, interactive: this.isInteractive }

    const secret = await resolveSecret(context, args.secret)

    await this.destroy(
      ui,
      {
        confirm: `Delete secret '${secret.key}'? It will be detached from every environment using it.`,
        spinner: 'Deleting secret...',
        json: 'Secret deleted.',
        done: 'Secret deleted',
      },
      async () => {
        await client.DELETE('/secrets/{secret}', { params: { path: { secret: secret.id } } })
      },
    )
  }
}
