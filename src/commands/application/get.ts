import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { ApplicationModel } from '../../models/application.js'
import type { Application } from '../../models/types.js'

export default class ApplicationGet extends CloudCommand {
  static override description = 'Get application details'

  static override aliases = ['app:get']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> application:get app-9d78d34d-d879-4f95-a912-c4242d79dc01',
    '<%= config.bin %> application:get my-app --json --fields=id,name,region',
  ]

  static override jsonModel = ApplicationModel

  static readonly includes = ['organization', 'environments', 'defaultEnvironment'] as const

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApplicationGet)

    this.parsedFlags = flags

    const identifier = args.application

    if (identifier === undefined) {
      // Resolving from a local config file, the origin remote, or an interactive select arrives
      // with the resolver layer.
      this.failAndExit('An application ID or name is required. Provide it as an argument.')
    }

    // Start the request before loading the UI so the ~120ms Ink/React/yoga import overlaps the
    // network wait instead of delaying it. `this.ui()` returns no-ops on JSON runs, so nothing
    // human reaches stdout and Ink is never imported.
    const request = this.fetchApplication(identifier)
    const ui = await this.ui()

    ui.intro('Application Details')

    const application = await ui.withSpinner('Fetching application...', () => request)

    this.emitJsonAndExit(application)

    ui.answered('Application', application.name, application.id)
    ui.dataList(await this.describe(application))
    ui.outro()
  }

  protected async fetchApplication(identifier: string): Promise<Application> {
    const client = this.client()

    const { data } = await client.GET('/applications/{application}', {
      params: {
        path: { application: identifier },
        query: { include: [...ApplicationGet.includes] },
      },
    })

    if (data === undefined) {
      this.failAndExit(`Application ${identifier} was not found.`)
    }

    return ApplicationModel.fromResource(data.data, data.included)
  }

  protected async describe(
    application: Application,
  ): Promise<import('../../ui/output.js').DataListEntry[]> {
    const entries: import('../../ui/output.js').DataListEntry[] = [
      ['ID', application.id],
      ['Name', application.name],
      ['Region', application.region],
    ]

    if (application.repositoryFullName !== null) {
      // Lazily imported: it shells out via execa, which JSON runs should not pay to load.
      const { repositoryUrl } = await import('../../services/source-providers.js')

      entries.push(['Repository', await repositoryUrl(application.repositoryFullName)])
    }

    if (application.rootDirectory !== null) {
      entries.push(['Root Directory', application.rootDirectory])
    }

    entries.push([
      'Environments',
      application.environments.map((environment) => [environment.name, environment.id] as const),
    ])

    if (application.organization !== null) {
      entries.push([
        'Organization',
        [[application.organization.name, application.organization.id] as const],
      ])
    }

    return entries
  }
}
