import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'

export default class EnvironmentDelete extends CloudCommand {
  static override description = 'Delete an environment'

  static override aliases = ['env:delete']

  static override args = {
    environment: Args.string({ description: 'The environment ID' }),
  }

  static override examples = [
    '<%= config.bin %> environment:delete staging',
    '<%= config.bin %> environment:delete env-9f02f903-… --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Deleting Environment')

    const client = await this.client(ui)

    const environment = await resolveEnvironment(
      { client, ui, interactive: this.isInteractive },
      args.environment,
    )

    await this.confirmDestructive(ui, `Delete environment '${environment.name}'?`)

    await ui.spin('Deleting environment...', () => this.deleteEnvironment(client, environment.id))

    this.emitJsonAndExit('Environment deleted.')

    ui.success(`Environment \`${environment.name}\` deleted.`)
  }

  protected async deleteEnvironment(client: CloudClient, id: string): Promise<void> {
    await client.DELETE('/environments/{environment}', {
      params: { path: { environment: id } },
    })
  }
}
