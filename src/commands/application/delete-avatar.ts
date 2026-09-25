import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveApplication } from '../../core/resolvers.js'

export default class ApplicationDeleteAvatar extends CloudCommand {
  static override description = "Delete an application's avatar"

  static override aliases = ['app:delete-avatar']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli(
    'application:delete-avatar my-app',
    'application:delete-avatar my-app --force',
  )

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApplicationDeleteAvatar)
    const { ui, client, context } = await this.begin('Delete Application Avatar', flags)

    const application = await resolveApplication(context, args.application)

    await this.destroy(
      ui,
      {
        confirm: `Delete the avatar for application \`${application.name}\`?`,
        spinner: 'Deleting avatar...',
        json: 'Avatar deleted.',
        done: `Avatar for application \`${application.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/applications/{application}/avatar', {
          params: { path: { application: application.id } },
        })
      },
    )
  }
}
