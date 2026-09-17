import { Args } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { resolveApplication } from '../../core/resolvers.js'
import { EnvironmentModel, statusLabel } from '../../models/environment.js'
import type { Environment } from '../../models/types.js'

export default class EnvironmentList extends CloudCommand {
  static override description = 'List all environments for an application'

  static override aliases = ['env:list']

  static override args = {
    application: Args.string({ description: 'The application ID or name' }),
  }

  static override examples = cli(
    'environment:list',
    'environment:list my-app --json --fields=id,name,branch',
  )

  static override jsonModel = EnvironmentModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentList)
    const { ui, client, context } = await this.begin('Environments', flags)

    // The resolver announces the application, so the command does not.
    const application = await resolveApplication(context, args.application)

    const environments = await ui.spin('Fetching environments...', () =>
      this.fetchEnvironments(client, application.id),
    )

    this.emitJsonAndExit(environments)

    if (environments.length === 0) {
      ui.warning('No environments found.')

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
      announce: false,
    })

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
