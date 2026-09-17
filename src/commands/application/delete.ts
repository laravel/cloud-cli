import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveApplication } from '../../core/resolvers.js'

export default class ApplicationDelete extends CloudCommand {
  static override description = 'Delete an application'

  static override aliases = ['app:delete']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli('application:delete my-app', 'application:delete my-app --force')

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApplicationDelete)
    const { ui, client, context } = await this.begin('Delete Application', flags)

    const application = await resolveApplication(context, args.application)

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
