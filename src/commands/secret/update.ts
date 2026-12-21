import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { resolveSecret } from '../../core/resolve-secret.js'
import { pipedInput } from '../../core/piped-input.js'
import { fetchPublicKey } from '../../core/secret-key.js'
import { SecretModel } from '../../models/secret.js'
import type { Secret } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

const MAX_NOTES = 500

/** What a changed secret value reads as. The plaintext must never reach the terminal. */
const HIDDEN = '••••••••'

const FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'value', label: 'Value' },
  { key: 'notes', label: 'Notes' },
] as const

export default class SecretUpdate extends CloudCommand {
  static override description = 'Update a secret'

  static override args = {
    secret: Args.string({ description: 'The secret ID' }),
  }

  static override examples = cli(
    'secret:update',
    'secret:update --notes="Rotated on release"',
    'cat key.pem | <%= config.bin %> secret:update SIGNING_KEY',
  )

  static override flags = {
    name: Flags.string({ description: 'The secret name, e.g. STRIPE_KEY' }),
    value: Flags.string({ description: 'A new secret value (may also be piped to STDIN)' }),
    'value-stdin': Flags.boolean({
      description: 'Wait for the value on STDIN, however long the writer takes (e.g. `op read`)',
      exclusive: ['value'],
    }),
    notes: Flags.string({ description: 'Notes describing the secret (max 500 characters)' }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = SecretModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(SecretUpdate)
    const { ui, client, context } = await this.begin('Update Secret', flags)

    const given = { ...flags }

    given.value ??= await pipedInput('value-stdin', flags['value-stdin'])

    const form = this.form(ui, { flags: given, args })

    const secret = await resolveSecret(context, args.secret)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given as Record<string, unknown>,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.key]

      if (typeof passed === 'string') {
        // The value is reported as changed without saying what it changed from or to.
        ui.change(
          field.label,
          field.key === 'value' ? null : wasFor(secret, field.key),
          field.key === 'value' ? HIDDEN : passed,
        )
      }
    }

    await this.confirmUpdate(ui, 'secret', fromFlags)

    const changingValue = changing.some((field) => field.key === 'value')

    const updated = await form.submit(async () => {
      const answers: Record<string, string> = {}

      for (const field of changing) {
        answers[field.key] = await form.field<string>(field.key, {
          sensitive: field.key === 'value',
          prompt: (current) => this.ask(ui, secret, field.key, current),
        })
      }

      // The key pair is only needed when there is a new value to seal.
      const publicKey = changingValue
        ? await ui.spin('Fetching public key...', () => fetchPublicKey(context))
        : null

      return ui.spin('Updating secret...', () =>
        update(client, secret.id, {
          // The API wants the name on every update, so the current one is resent when unchanged.
          key: answers.name ?? secret.key,
          ...(publicKey === null
            ? {}
            : { value: publicKey.encrypt(answers.value ?? ''), key_pair_id: publicKey.id }),
          ...(answers.notes === undefined ? {} : { notes: answers.notes }),
        }),
      )
    })

    this.respond(updated)

    ui.success(`Secret \`${updated.key}\` updated.`)
  }

  private ask(ui: Ui, secret: Secret, key: string, current: string | undefined): Promise<string> {
    if (key === 'name') {
      return ui.text({
        label: 'Secret name',
        defaultValue: current ?? secret.key,
        required: true,
      })
    }

    if (key === 'notes') {
      return ui.text({
        label: 'Notes',
        placeholder: 'Optional',
        defaultValue: current ?? secret.notes ?? '',
        validate: (entered) =>
          entered.length > MAX_NOTES ? 'The notes cannot exceed 500 characters.' : undefined,
      })
    }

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

const wasFor = (secret: Secret, key: string): string | null =>
  key === 'name' ? secret.key : secret.notes

type Body = { key: string; value?: string; key_pair_id?: string; notes?: string }

async function update(client: CloudClient, id: string, body: Body): Promise<Secret> {
  const { data } = await client.PATCH('/secrets/{secret}', {
    params: { path: { secret: id } },
    body,
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the updated secret.')
  }

  return SecretModel.fromResource(data.data)
}
