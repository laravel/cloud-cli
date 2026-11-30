import { Args, Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import { oneOf, type RequestBody } from '../../api/requests.js'
import { modelGatewayKeyAccessLevelValues as LEVELS } from '../../api/schema.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import {
  accessLevelLabel,
  ACCESS_LEVELS,
  budgetCents,
  budgetLabel,
  budgetProblem,
  resolveActiveModelGatewayKey,
} from '../../core/resolve-model-gateway.js'
import { ModelGatewayKeyModel } from '../../models/model-gateway-key.js'
import type { ModelGatewayKey } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { cli } from '@laravel/baton/oclif'

type Body = RequestBody<'/model-gateway/keys/{modelGatewayKey}', 'patch'>

const FIELDS = [
  {
    key: 'name',
    flag: 'name',
    label: 'Name',
    was: (key: ModelGatewayKey) => key.name,
    shows: (passed: string) => passed,
    ask: (ui: Ui, key: ModelGatewayKey, current: string | undefined) =>
      ui.text({ label: 'Name', defaultValue: current ?? key.name, required: true }),
    write: (body: Body, answer: string) => {
      body.name = answer
    },
  },
  {
    key: 'access_level',
    flag: 'access-level',
    label: 'Access level',
    was: (key: ModelGatewayKey) => accessLevelLabel(key.accessLevel),
    shows: accessLevelLabel,
    ask: (ui: Ui, key: ModelGatewayKey, current: string | undefined) =>
      ui.select({
        label: 'Access level',
        options: ACCESS_LEVELS.map((option) => ({ value: option.value, label: option.option })),
        defaultValue: current ?? key.accessLevel,
      }),
    write: (body: Body, answer: string) => {
      body.access_level = accessLevel(answer)
    },
  },
  {
    key: 'budget_cents',
    flag: 'budget',
    label: 'Budget',
    was: (key: ModelGatewayKey) => budgetLabel(key.budgetCents),
    shows: (passed: string) => budgetLabel(budgetCents(passed)),
    ask: (ui: Ui, key: ModelGatewayKey, current: string | undefined) =>
      ui.text({
        label: 'Budget',
        placeholder: 'None',
        defaultValue: current ?? (key.budgetCents === null ? '' : String(key.budgetCents / 100)),
        hint: 'The most the key may spend each billing period, in dollars, from $1 to $100,000. Leave empty to remove the budget.',
        validate: budgetProblem,
      }),
    // Null is how the API removes a budget; leaving the field out keeps the current one.
    write: (body: Body, answer: string) => {
      body.budget_cents = budgetCents(answer)
    },
  },
] as const

export default class ModelGatewayKeyUpdate extends CloudCommand {
  static override description = 'Rename a Model gateway key or change its access level or budget'

  static override args = {
    key: Args.string({ description: 'The key ID or name' }),
  }

  static override examples = cli(
    'model-gateway-key:update',
    'model-gateway-key:update production --access-level=internal',
    'model-gateway-key:update staging --budget=50',
    'model-gateway-key:update staging --no-budget',
  )

  static override flags = {
    name: Flags.string({ description: 'Key name, unique among active keys' }),
    'access-level': Flags.string({
      description: `Where the key is accepted (${LEVELS.join(', ')})`,
    }),
    budget: Flags.string({
      description: 'The most the key may spend each billing period, in dollars',
      exclusive: ['no-budget'],
    }),
    'no-budget': Flags.boolean({ description: 'Remove the budget' }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = ModelGatewayKeyModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ModelGatewayKeyUpdate)
    const { ui, client, context } = await this.begin('Update Model Gateway Key', flags)

    // An empty budget is how removing it is said, to a flag and to the prompt alike.
    const given: Record<string, unknown> = {
      ...flags,
      budget: flags['no-budget'] === true ? '' : flags.budget,
    }
    const form = this.form(ui, { flags: given, args })

    const key = await resolveActiveModelGatewayKey(context, args.key)

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag]

      if (typeof passed === 'string') {
        ui.change(field.label, field.was(key), field.shows(passed))
      }
    }

    await this.confirmUpdate(ui, 'Model gateway key', fromFlags)

    const updated = await form.submit(async () => {
      const body: Body = {}

      for (const field of changing) {
        field.write(
          body,
          await form.field<string>(field.key, {
            flag: field.flag,
            prompt: (current) => field.ask(ui, key, current),
          }),
        )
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
