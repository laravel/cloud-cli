import { Args, Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import { oneOf } from '../../api/requests.js'
import { modelGatewayKeyAccessLevelValues as LEVELS } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import {
  accessLevelLabel,
  ACCESS_LEVELS,
  resolveActiveModelGatewayKey,
} from '../../core/resolve-model-gateway.js'
import { ModelGatewayKeyModel } from '../../models/model-gateway-key.js'
import type { ModelGatewayKey } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { cli } from '@laravel/baton/oclif'

const FIELDS = [
  { key: 'name', flag: 'name', label: 'Name' },
  { key: 'access_level', flag: 'access-level', label: 'Access level' },
] as const

export default class ModelGatewayKeyUpdate extends CloudCommand {
  static override description = 'Rename a Model gateway key or change its access level'

  static override args = {
    key: Args.string({ description: 'The key ID or name' }),
  }

  static override examples = cli(
    'model-gateway-key:update',
    'model-gateway-key:update production --access-level=internal',
  )

  static override flags = {
    name: Flags.string({ description: 'Key name, unique among active keys' }),
    'access-level': Flags.string({
      description: `Where the key is accepted (${LEVELS.join(', ')})`,
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = ModelGatewayKeyModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ModelGatewayKeyUpdate)
    const { ui, client, context } = await this.begin('Update Model Gateway Key', flags)
    const form = this.form(ui, { flags, args })

    const key = await resolveActiveModelGatewayKey(context, args.key)

    const given: Record<string, unknown> = flags

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag]

      if (typeof passed === 'string') {
        ui.change(
          field.label,
          field.key === 'name' ? key.name : accessLevelLabel(key.accessLevel),
          field.key === 'name' ? passed : accessLevelLabel(passed),
        )
      }
    }

    await this.confirmUpdate(ui, 'Model gateway key', fromFlags)

    const updated = await form.submit(async () => {
      const body: { name?: string; access_level?: (typeof LEVELS)[number] } = {}

      for (const field of changing) {
        const answer = await form.field<string>(field.key, {
          flag: field.flag,
          prompt: (current) => ask(ui, key, field.key, current),
        })

        if (field.key === 'name') {
          body.name = answer
        } else {
          body.access_level = accessLevel(answer)
        }
      }

      return ui.spin('Updating key...', async () => {
        const { data } = await client.PATCH('/model-gateway/keys/{modelGatewayKey}', {
          params: { path: { modelGatewayKey: key.id } },
          body,
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the updated key.')
        }

        return ModelGatewayKeyModel.fromResource(sameResource(data.data), data.included)
      })
    })

    this.respond(updated)

    ui.success(`Model gateway key \`${updated.name}\` updated.`)
  }
}

function accessLevel(level: string): (typeof LEVELS)[number] {
  const chosen = oneOf(LEVELS, level)

  if (chosen === undefined) {
    throw new CloudError(`Unknown access level [${level}]. Use one of: ${LEVELS.join(', ')}.`, {
      code: 'invalid_usage',
    })
  }

  return chosen
}

const ask = (
  ui: Ui,
  key: ModelGatewayKey,
  field: 'name' | 'access_level',
  current: string | undefined,
): Promise<string> =>
  field === 'name'
    ? ui.text({ label: 'Name', defaultValue: current ?? key.name, required: true })
    : ui.select({
        label: 'Access level',
        options: ACCESS_LEVELS.map((option) => ({ value: option.value, label: option.option })),
        defaultValue: current ?? key.accessLevel,
      })
