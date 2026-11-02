import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { fetchSendingKeys, SENDING_KEY_COLUMNS, whenResendIsAvailable } from '../../core/resend.js'
import { ResendSendingKeyModel } from '../../models/resend-sending-key.js'

export default class ResendKeys extends CloudCommand {
  static override description = 'List the Resend sending keys an environment can reuse'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli('resend:keys', 'resend:keys production --json')

  static override flags = { ...listFlags }

  static override jsonModel = ResendSendingKeyModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ResendKeys)
    const { ui, context } = await this.begin('Sending Keys', flags)

    const environment = await resolveEnvironment(context, args.environment)

    await whenResendIsAvailable(() =>
      this.browse(ui, () => fetchSendingKeys(context, environment.id), {
        label: 'Sending key',
        fetching: 'Fetching sending keys...',
        empty: 'No sending keys to reuse. Attaching Resend creates a new one.',
        id: (key) => key.id,
        columns: SENDING_KEY_COLUMNS,
      }),
    )
  }
}
