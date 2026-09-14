import { Args } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveApplication } from '../../core/resolvers.js'
import { EnvironmentModel } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'
import { statusLabel } from '../../models/environment.js'

export default class EnvironmentList extends CloudCommand {
  static override description = 'List all environments for an application'

  static override aliases = ['env:list']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> environment:list',
    '<%= config.bin %> environment:list my-app --json --fields=id,name,branch',
  ]

  static override jsonModel = EnvironmentModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentList)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Environments')

    // The resolver announces the application; the PHP announces it a second time straight after.
    const application = await resolveApplication(
      { client, ui, interactive: this.isInteractive },
      args.application,
    )

    const environments = await ui.spin('Fetching environments...', () =>
      this.fetchEnvironments(client, application.id),
    )

    this.emitJsonAndExit(environments)

    if (environments.length === 0) {
      ui.warning('No environments found.')
      ui.outro()

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Branch', 'Status'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Environment' }),
      rows: environments.map((environment) => [
        environment.id,
        environment.name,
        environment.branch ?? '—',
        statusLabel(environment),
      ]),
    })

    ui.outro()

    if (chosen !== null) {
      const environment = environments[chosen]

      if (environment !== undefined) {
        await this.config.runCommand('environment:get', [environment.id])
      }
    }
  }

  protected async fetchEnvironments(
    client: CloudClient,
    applicationId: string,
  ): Promise<Environment[]> {
    const { data } = await client.GET('/applications/{application}/environments', {
      params: { path: { application: applicationId }, query: { include: ['application'] } },
    })

    return (data?.data ?? []).map((resource) =>
      EnvironmentModel.fromResource(resource, data?.included),
    )
  }
}
