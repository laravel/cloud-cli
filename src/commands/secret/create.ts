import { Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { pipedInput } from '../../core/piped-input.js'
import { fetchPublicKey } from '../../core/secret-key.js'
import { SecretModel } from '../../models/secret.js'
import type { Secret } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

const MAX_NOTES = 500

export default class SecretCreate extends CloudCommand {
  static override description = 'Create a new secret'

  static override examples = cli(
    'secret:create',
    'secret:create --name=STRIPE_KEY --value=sk_live_...',
    'cat key.pem | <%= config.bin %> secret:create --name=SIGNING_KEY',
    'op read op://Vault/Stripe/key | <%= config.bin %> secret:create --name=STRIPE_KEY --value-stdin',
  )

  static override flags = {
    name: Flags.string({ description: 'The secret name, e.g. STRIPE_KEY' }),
    value: Flags.string({ description: 'The secret value (may also be piped to STDIN)' }),
    'value-stdin': Flags.boolean({
      description: 'Wait for the value on STDIN, however long the writer takes (e.g. `op read`)',
      exclusive: ['value'],
    }),
    notes: Flags.string({ description: 'Notes describing the secret (max 500 characters)' }),
  }

  static override jsonModel = SecretModel

  async run(): Promise<void> {
    const { flags } = await this.parse(SecretCreate)
    const { ui, client, context } = await this.begin('Create Secret', flags)

    // Piped in rather than typed, so the value never lands in shell history or the process list.
    const given = { ...flags }

    given.value ??= await pipedInput('value-stdin', flags['value-stdin'])

    const form = this.form(ui, { flags: given })
    const publicKey = await ui.spin('Fetching public key...', () => fetchPublicKey(context))

    const secret = await form.submit(async () => {
      const key = await form.field<string>('key', {
        flag: 'name',
        prompt: (current) =>
          ui.text({
            label: 'Secret name',
            placeholder: 'STRIPE_KEY',
            defaultValue: current ?? '',
            required: true,
          }),
      })

      const value = await form.field<string>('value', {
        sensitive: true,
        prompt: () => this.askForValue(ui),
      })

      const notes = await form.field<string>('notes', {
        prompt: (current) =>
          ui.text({
            label: 'Notes',
            placeholder: 'Optional',
            defaultValue: current ?? '',
            validate: (entered) =>
              entered.length > MAX_NOTES ? 'The notes cannot exceed 500 characters.' : undefined,
          }),
        fallback: () => '',
      })

      return ui.spin('Creating secret...', () =>
        createSecret(client, {
          key_pair_id: publicKey.id,
          key,
          value: publicKey.encrypt(value),
          notes: notes === '' ? null : notes,
        }),
      )
    })

    this.respond(secret)

    ui.success(`Secret \`${secret.key}\` created.`)
  }

  /** Masked unless `--show-sensitive` says otherwise, which is the one thing that flag does here. */
  protected askForValue(ui: Ui): Promise<string> {
    const shared = {
      label: 'Value',
      required: true,
      hint: 'The value is encrypted before it leaves your machine.',
    }

    return this.parsedFlags?.['show-sensitive'] === true
      ? ui.text({ ...shared, defaultValue: '' })
      : ui.password(shared)
  }
}

type Body = { key_pair_id: string; key: string; value: string; notes: string | null }

async function createSecret(client: CloudClient, body: Body): Promise<Secret> {
  const { data } = await client.POST('/secrets', { body })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created secret.')
  }

  return SecretModel.fromResource(data.data)
}
