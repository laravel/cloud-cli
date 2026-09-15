import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveApplication } from '../../core/resolvers.js'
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

    const ui = await this.ui()

    ui.intro('Application Details')

    const client = await this.client(ui)

    const application = await resolveApplication(
      { client, ui, interactive: this.isInteractive },
      args.application,
      { announce: false },
    )

    this.emitJsonAndExit(application)

    ui.dataList(await this.describe(application))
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
      const { repositoryUrl } = await import('../../core/source-providers.js')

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
