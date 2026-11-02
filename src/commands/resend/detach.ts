import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveResendEnvironment, whenResendIsAvailable } from '../../core/resend.js'
import { CloudError } from '../../core/errors.js'

export default class ResendDetach extends CloudCommand {
  static override description = 'Detach Resend from an environment'

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli('resend:detach', 'resend:detach production --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ResendDetach)
    const { ui, client, context } = await this.begin('Detach Resend', flags)

    const environment = await resolveResendEnvironment(context, args.environment, true)

    if (environment.resend === null) {
      throw new CloudError(`Resend is not attached to \`${environment.name}\`.`)
    }

    await this.destroy(
      ui,
      {
        confirm: `Detach Resend from \`${environment.name}\`?`,
        spinner: 'Detaching Resend...',
        json: 'Resend detached.',
        done: `Resend detached from \`${environment.name}\`.`,
      },
      () =>
        whenResendIsAvailable(async () => {
          await client.DELETE('/environments/{environment}/resend', {
            params: { path: { environment: environment.id } },
          })
        }),
    )
  }
}
