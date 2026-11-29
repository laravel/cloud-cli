import { Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import {
  amountProblem,
  autoTopUpLabel,
  fetchCredits,
  toCents,
} from '../../core/model-gateway-credits.js'
import { announceOrganization } from '../../core/resolvers.js'
import { dollars, fromWire, ModelGatewayCreditsModel } from '../../models/model-gateway-credits.js'
import type { RequestBody } from '../../api/requests.js'
import { booleanFlag, cli } from '@laravel/baton/oclif'

export default class ModelGatewayTopUp extends CloudCommand {
  static override description =
    "Buy Model gateway credits with the organization's card, and set or turn off the automatic top-up"

  static override examples = cli(
    'model-gateway:top-up',
    'model-gateway:top-up --amount=25 --force',
    'model-gateway:top-up --amount=50 --auto-top-up=true --threshold=10 --force',
  )

  static override flags = {
    amount: Flags.string({ description: 'How much to buy, in dollars' }),
    'auto-top-up': booleanFlag({
      description: 'Buy the same amount again whenever the balance falls to --threshold',
    }),
    threshold: Flags.string({
      description: 'The balance, in dollars, that triggers an automatic top-up',
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = ModelGatewayCreditsModel

  async run(): Promise<void> {
    const { flags } = await this.parse(ModelGatewayTopUp)
    const { ui, client, context } = await this.begin('Top Up Model Gateway Credits', flags)

    await announceOrganization(context)

    const current = await ui.spin('Fetching credits...', () => fetchCredits(context))

    ui.value('Balance', dollars(current.balanceCents))

    const form = this.form(ui, { flags })

    const { credits, amountCents } = await form.submit(async () => {
      const amount = await form.field<string>('amount_cents', {
        flag: 'amount',
        prompt: (entered) =>
          ui.text({
            label: 'Top-up amount',
            placeholder: dollars(current.minimumTopUpCents),
            defaultValue: entered ?? '',
            required: true,
            hint: `In dollars. Minimum ${dollars(current.minimumTopUpCents)}.`,
            validate: (value) => amountProblem(value, current.minimumTopUpCents),
          }),
      })

      const amountCents = cents('amount', amount)

      // Left alone, automatic top-up stays as it is, unless a threshold was given: that only means
      // something with it on.
      const autoByDefault = current.autoTopUp !== null || flags.threshold !== undefined

      const auto = await form.field<string>('auto_top_up', {
        flag: 'auto-top-up',
        prompt: async () =>
          String(
            await ui.confirm({
              label: 'Top up automatically when the balance runs low?',
              defaultValue: autoByDefault,
            }),
          ),
        fallback: () => String(autoByDefault),
      })

      const body: RequestBody<'/model-gateway/credits/top-ups', 'post'> = {
        amount_cents: amountCents,
        auto_top_up: auto === 'true',
      }

      if (body.auto_top_up) {
        const threshold = await form.field<string>('threshold_cents', {
          flag: 'threshold',
          prompt: (entered) =>
            ui.text({
              label: 'Threshold amount',
              defaultValue:
                entered ??
                String((current.autoTopUp?.thresholdCents ?? current.minimumThresholdCents) / 100),
              required: true,
              hint: `Buy ${dollars(amountCents)} whenever the balance falls to this. Minimum ${dollars(current.minimumThresholdCents)}.`,
              validate: (value) => amountProblem(value, current.minimumThresholdCents),
            }),
          fallback: () =>
            current.autoTopUp === null ? undefined : String(current.autoTopUp.thresholdCents / 100),
        })

        if (threshold !== undefined) {
          body.threshold_cents = cents('threshold', threshold)
        }
      }

      await this.confirmDestructive(
        ui,
        `Charge ${dollars(amountCents)} to the organization's card?`,
      )

      return ui.spin('Topping up...', async () => {
        const { data } = await client.POST('/model-gateway/credits/top-ups', { body })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the Model gateway credits.')
        }

        return { credits: fromWire(data.data), amountCents }
      })
    })

    this.respond(credits)

    ui.success(`Top-up of ${dollars(amountCents)} started.`)
    ui.details([{ label: 'Automatic Top-Up', value: autoTopUpLabel(credits) }])
    ui.info('The payment completes in the background. Credits are added once it succeeds.')
  }
}

function cents(flag: string, entered: string): number {
  const value = toCents(entered)

  if (value === null) {
    throw new CloudError(`--${flag} must be an amount in dollars, such as 25 or 25.50.`, {
      code: 'invalid_usage',
    })
  }

  return value
}
