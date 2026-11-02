import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { resolveApplication } from '../../core/resolvers.js'
import { ApplicationModel } from '../../models/application.js'
import type { Application } from '../../models/types.js'

export default class ApplicationGet extends CloudCommand {
  static override description = 'Get application details'

  static override aliases = ['app:get']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli(
    'application:get app-9d78d34d-d879-4f95-a912-c4242d79dc01',
    'application:get my-app --json --fields=id,name,region',
  )

  static override jsonModel = ApplicationModel

  static readonly includes = ['organization', 'environments', 'defaultEnvironment'] as const

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ApplicationGet)
    const { ui, context } = await this.begin('Application Details', flags)

    const application = await resolveApplication(context, args.application, { announce: false })

    this.respond(application)

    ui.details(await this.describe(application))
  }

  protected async describe(
    application: Application,
  ): Promise<import('../../ui/output.js').DetailEntry[]> {
    const entries: import('../../ui/output.js').DetailEntry[] = [
      { label: 'Name', value: application.name },
      { label: 'ID', value: application.id },
      { label: 'Region', value: application.region },
    ]

    if (application.repositoryFullName !== null) {
      // Lazily imported: it shells out via execa, which JSON runs should not pay to load.
      const { repositoryUrl } = await import('../../core/source-providers.js')

      entries.push({
        label: 'Repository',
        value: await repositoryUrl(application.repositoryFullName),
      })
    }

    if (application.rootDirectory !== null) {
      entries.push({ label: 'Root Directory', value: application.rootDirectory })
    }

    entries.push(
      { label: 'Framework', value: application.framework },
      { label: 'Language', value: application.language },
    )

    if (application.notes !== null) {
      entries.push({ label: 'Notes', value: application.notes })
    }

    entries.push({
      label: 'Environments',
      value: application.environments.map((environment) => ({
        value: environment.name,
        suffix: environment.id,
      })),
    })

    if (application.organization !== null) {
      entries.push({
        label: 'Organization',
        value: application.organization.name,
        suffix: application.organization.id,
      })
    }

    return entries
  }
}
