import { Args } from '@oclif/core'
import { CloudCommand } from '../core/cloud-command.js'
import { openUrl } from '../core/open.js'
import { ensureRemoteGitRepo } from '../core/remote-repo.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import { resolveApplication } from '../core/resolvers.js'

export default class Browser extends CloudCommand {
  static override description = 'Open the application in the browser'

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name of the environment to deploy' }),
  }

  static override examples = [
    '<%= config.bin %> browser',
    '<%= config.bin %> browser my-app production',
  ]

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Browser)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Opening Site in Browser')

    const client = await this.client(ui)

    await ensureRemoteGitRepo(ui, this.isInteractive)

    const context = { client, ui, interactive: this.isInteractive }
    const application = await resolveApplication(context, args.application)
    const environment = await resolveEnvironment(context, args.environment, { application })

    if (environment.url === '') {
      ui.warning('No site found for this environment.')
      ui.outro()

      this.exit(1)
    }

    await openUrl(environment.url)

    ui.outro(environment.url)
  }
}
