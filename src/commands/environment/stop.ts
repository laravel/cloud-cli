import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { EnvironmentModel } from '../../models/environment.js'

export default class EnvironmentStop extends CloudCommand {
  static override description = 'Stop an environment, canceling any deployment in progress'

  static override aliases = ['env:stop']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = cli('environment:stop staging', 'environment:stop staging --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentStop)
    const { ui, client, context } = await this.begin('Stop Environment', flags)

    const environment = await resolveEnvironment(context, args.environment)

    // Destructive rather than a plain confirm: the site goes down, and a deployment in progress is
    // canceled with it, which nothing brings back.
    await this.confirmDestructive(ui, `Stop environment \`${environment.name}\`?`)

    // Re-fetched, since the response carries no relationships and the model reads several.
    const stopped = await ui.spin('Stopping environment...', async () => {
      await client.POST('/environments/{environment}/stop', {
        params: { path: { environment: environment.id } },
      })

      return resolveEnvironment({ client, ui, interactive: false }, environment.id, {
        announce: false,
      })
    })

    this.emitJsonAndExit(stopped)

    ui.success(`Environment \`${stopped.name}\` stopped.`)
  }
}
