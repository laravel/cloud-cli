import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveSecret } from '../../core/resolve-secret.js'

export default class SecretDelete extends CloudCommand {
  static override description = 'Delete a secret'

  static override args = {
    secret: Args.string({ description: 'The secret ID' }),
  }

  static override examples = cli('secret:delete', 'secret:delete --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(SecretDelete)
    const { ui, client, context } = await this.begin('Delete Secret', flags)

    const secret = await resolveSecret(context, args.secret)

    ui.warning('Deleting a secret detaches it from every environment using it.')

    await this.destroy(
      ui,
      {
        confirm: `Delete secret \`${secret.key}\`?`,
        spinner: 'Deleting secret...',
        json: 'Secret deleted.',
        done: `Secret \`${secret.key}\` deleted.`,
      },
      async () => {
        await client.DELETE('/secrets/{secret}', { params: { path: { secret: secret.id } } })
      },
    )
  }
}
