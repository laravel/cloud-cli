import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveEnvironment } from '../../core/resolve-environment.js'
import { resolveApplication } from '../../core/resolvers.js'
import { applicationUrl } from '../../models/application.js'
import { EnvironmentModel, statusLabel } from '../../models/environment.js'
import type { DataListEntry } from '../../ui/components/DataList.js'

export default class EnvironmentGet extends CloudCommand {
  static override description = 'Get environment details'

  static override aliases = ['env:get']

  static override args = {
    environment: Args.string({ description: 'The environment ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> environment:get',
    '<%= config.bin %> environment:get production --json --fields=id,name,url',
  ]

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Environment Details')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const environment = await resolveEnvironment(context, args.environment, { announce: false })

    this.emitJsonAndExit(environment)

    // Re-fetched whole for the dashboard URL: what the environment carries is a summary, and the
    // URL needs the organisation slug.
    const application = await resolveApplication(
      context,
      environment.application?.id ?? undefined,
      { announce: false },
    )

    ui.dataList(this.describe(environment, application))
  }

  protected describe(
    environment: Parameters<typeof statusLabel>[0],
    application: Parameters<typeof applicationUrl>[0],
  ): DataListEntry[] {
    return [
      ['Name', environment.name],
      ['ID', environment.id],
      ['Branch', environment.branch ?? 'N/A'],
      ['Status', statusLabel(environment)],
      ['Web URL', environment.url],
      ['Dashboard URL', applicationUrl(application, environment.name)],
      ['PHP Version', environment.phpMajorVersion],
      ['Instances', String((environment.instances ?? []).length)],
    ]
  }
}
