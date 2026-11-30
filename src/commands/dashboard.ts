import { Args } from '@oclif/core'
import type { CloudClient } from '../api/client.js'
import { CloudCommand } from '../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { openUrl } from '../core/open.js'
import { ensureRemoteGitRepo } from '../core/remote-repo.js'
import { resolveEnvironment } from '../core/resolve-environment.js'
import { ApplicationModel, applicationUrl } from '../models/application.js'
import type { Application } from '../models/types.js'
import { CloudError } from '../core/errors.js'

export default class Dashboard extends CloudCommand {
  static override description = 'Open the application in the Cloud dashboard'

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli('dashboard', 'dashboard my-app')

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Dashboard)
    const { ui, client, context } = await this.begin('Open Dashboard', flags)

    // A named application needs no checkout; only working one out from the remote does.
    if (args.application === undefined) {
      await ensureRemoteGitRepo(ui, this.isInteractive)
    }

    // `dashboard my-app` opens that application, which is what the help text promises.
    const environment = await resolveEnvironment(context, undefined, {
      application: args.application,
    })

    // What an environment carries is a summary of its application, and the dashboard URL needs
    // the organization slug — which only the full resource has.
    const application = await fetchApplication(client, environment.application?.id ?? '')

    if (application === null) {
      throw new CloudError('Unable to read the application this environment belongs to.')
    }

    const url = applicationUrl(application, environment.name)

    await openUrl(url)

    ui.success(url)
  }
}

async function fetchApplication(client: CloudClient, id: string): Promise<Application | null> {
  if (id === '') {
    return null
  }

  const { data } = await client.GET('/applications/{application}', {
    params: {
      path: { application: id },
      query: { include: ['organization', 'environments', 'defaultEnvironment'] },
    },
  })

  return data === undefined ? null : ApplicationModel.fromResource(data.data, data.included)
}
