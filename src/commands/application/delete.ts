import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveApplication } from '../../core/resolvers.js'

export default class ApplicationDelete extends CloudCommand {
  static override description = 'Delete an application'

  static override aliases = ['app:delete']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> application:delete my-app',
    '<%= config.bin %> application:delete my-app --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApplicationDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Delete Application')

    const client = await this.client(ui)

    const application = await resolveApplication(
      { client, ui, interactive: this.isInteractive },
      args.application,
    )

    await this.confirmDestructive(ui, `Delete application \`${application.name}\`?`)

    await ui.spin('Deleting application...', () => this.deleteApplication(client, application.id))

    this.emitJsonAndExit('Application deleted.')

    ui.success(`Application \`${application.name}\` deleted.`)
  }

  protected async deleteApplication(client: CloudClient, id: string): Promise<void> {
    await client.DELETE('/applications/{application}', {
      params: { path: { application: id } },
    })
  }
}
