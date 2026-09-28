import { Args } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import type { Page } from '@laravel/nib/contract'
import { pageQuery, toPage } from '../../api/pages.js'
import { listFlags } from '../../core/list-flags.js'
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

  static override flags = { ...listFlags }

  static override jsonModel = EnvironmentModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentList)
    const { ui, client, context } = await this.begin('Environments', flags)

    // The resolver announces the application, so the command does not.
    const application = await resolveApplication(context, args.application)

    await this.browse(
      ui,
      (page, name) => this.fetchEnvironments(client, application.id, page, name),
      {
        label: 'Environment',
        fetching: 'Fetching environments...',
        filtersByName: true,
        empty: 'No environments found.',
        id: (environment) => environment.id,
        columns: {
          headers: ['ID', 'Name', 'Branch', 'Status'],
          row: (environment) => [
            environment.name,
            environment.branch ?? '—',
            statusLabel(environment),
          ],
        },
        opens: 'environment:get',
      },
    )
  }

  protected async fetchEnvironments(
    client: CloudClient,
    applicationId: string,
    page: number,
    name?: string,
  ): Promise<Page<Environment>> {
    const { data } = await client.GET('/applications/{application}/environments', {
      params: {
        path: { application: applicationId },
        query: {
          include: ['application'],
          ...pageQuery(page),
          ...(name === undefined ? {} : { 'filter[name]': name }),
        },
      },
    })

    return toPage(data, (resource) => EnvironmentModel.fromResource(resource, data?.included))
  }
}
