import { Args } from '@oclif/core'
import { CloudCommand } from '../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { openUrl } from '../core/open.js'
import { siteUrl } from '../models/environment.js'
import { ensureRemoteGitRepo } from '../core/remote-repo.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import { resolveApplication } from '../core/resolvers.js'

export default class Browser extends CloudCommand {
  static override description = 'Open the application in the browser'

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
    environment: Args.string({ description: 'The name of the environment to open' }),
  }

  static override examples = cli('browser', 'browser my-app production')

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Browser)
    const { ui, context } = await this.begin('Open Site in Browser', flags)

    // A named application needs no checkout; only working one out from the remote does.
    if (args.application === undefined) {
      await ensureRemoteGitRepo(ui, this.isInteractive)
    }

    const application = await resolveApplication(context, args.application)
    const environment = await resolveEnvironment(context, args.environment, { application })

    const url = siteUrl(environment)

    if (url === '') {
      ui.warning('No site found for this environment.')

      this.exit(1)
    }

    await openUrl(url)

    ui.success(url)
  }
}
