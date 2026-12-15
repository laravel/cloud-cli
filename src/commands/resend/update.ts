import { Args, Flags } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import {
  resolveResendEnvironment,
  senderFields,
  verifiedSendingDomains,
  whenResendIsAvailable,
} from '../../core/resend.js'
import { CloudError } from '../../core/errors.js'
import { EnvironmentModel } from '../../models/environment.js'
import { cloud } from '../../core/laravel-cli.js'

export default class ResendUpdate extends CloudCommand {
  static override description = "Change the sender for an environment's Resend integration"

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli(
    'resend:update',
    'resend:update production --from-address=team@example.com --from-name="My App"',
  )

  static override flags = {
    'from-address': Flags.string({
      description: 'The sender address, on a verified sending domain',
    }),
    'from-name': Flags.string({ description: 'The sender name' }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ResendUpdate)
    const { ui, client, context } = await this.begin('Update Resend', flags)
    const form = this.form(ui, { flags, args })

    const environment = await resolveResendEnvironment(context, args.environment, true)
    const resend = environment.resend

    if (resend === null) {
      throw new CloudError(
        `Resend is not attached to \`${environment.name}\`. Attach it with \`${cloud()} resend:attach\`.`,
      )
    }

    const domains = await verifiedSendingDomains(context)

    const updated = await form.submit(async () => {
      const body = await senderFields(form, context, domains, {
        address: resend.fromAddress ?? undefined,
        name: resend.fromName ?? undefined,
      })

      return ui.spin('Updating Resend...', () =>
        whenResendIsAvailable(async () => {
          const { data } = await client.PATCH('/environments/{environment}/resend', {
            params: { path: { environment: environment.id } },
            body,
          })

          if (data === undefined) {
            throw new CloudError('Laravel Cloud did not return the updated environment.')
          }

          return EnvironmentModel.fromResource(sameResource(data.data), data.included)
        }),
      )
    })

    this.respond(updated)

    ui.success(`Resend for \`${updated.name}\` updated.`)
  }
}
