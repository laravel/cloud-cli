import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveActiveModelGatewayKey } from '../../core/resolve-model-gateway.js'
import { cli } from '@laravel/baton/oclif'

export default class ModelGatewayKeyRevoke extends CloudCommand {
  static override description =
    'Revoke a Model gateway key and detach it from every environment. This cannot be undone'

  static override args = {
    key: Args.string({ description: 'The key ID or name' }),
  }

  static override examples = cli(
    'model-gateway-key:revoke',
    'model-gateway-key:revoke production --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ModelGatewayKeyRevoke)
    const { ui, client, context } = await this.begin('Revoke Model Gateway Key', flags)

    const key = await resolveActiveModelGatewayKey(context, args.key)

    if (key.environments.length > 0) {
      ui.warning(
        `Revoking also detaches it from ${key.environments.map((environment) => `\`${environment.name}\``).join(', ')}. They stop receiving it from their next deployment.`,
      )
    }

    await this.destroy(
      ui,
      {
        confirm: `Revoke Model gateway key \`${key.name}\`?`,
        spinner: 'Revoking key...',
        json: 'Model gateway key revoked.',
        done: `Model gateway key \`${key.name}\` revoked.`,
      },
      async () => {
        await client.DELETE('/model-gateway/keys/{modelGatewayKey}', {
          params: { path: { modelGatewayKey: key.id } },
        })
      },
    )
  }
}
