import { Args } from '@oclif/core'
import { sameResource } from '../../api/jsonapi.js'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import type { Page } from '@laravel/baton/core'
import { pageQuery, toPage } from '../../api/pages.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import { environmentStatusValues } from '../../api/schema.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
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

  static override flags = {
    ...listFlags,
    name: filterFlag('name'),
    status: filterFlag('status', environmentStatusValues),
    slug: filterFlag('slug'),
  }

  static override jsonModel = EnvironmentModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(EnvironmentList)
    const filters = {
      name: filterValue('name', flags.name),
      status: filterValue('status', flags.status, environmentStatusValues),
      slug: filterValue('slug', flags.slug),
    }

    const { ui, client, context } = await this.begin('Environments', flags)

    // The resolver announces the application, so the command does not.
    const application = await resolveApplication(context, args.application)

    await this.browse(
      ui,
      // A search narrows by name on the server, so it takes the place of `--name` while it runs.
      (page, name) =>
        this.fetchEnvironments(client, application.id, page, {
          ...filters,
          name: name ?? filters.name,
        }),
      {
        label: 'Environment',
        fetching: 'Fetching environments...',
        filtersByName: true,
        empty: 'No environments found.',
        id: (environment) => environment.id,
        columns: {
          headers: ['ID', 'Name', 'Branch', 'Status'],
          row: (environment) => [
            environment.id,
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
    filters: { name?: string | undefined; status?: string | undefined; slug?: string | undefined },
  ): Promise<Page<Environment>> {
    const { data } = await client.GET('/applications/{application}/environments', {
      params: {
        path: { application: applicationId },
        query: {
          include: ['application'],
          ...pageQuery(page),
          ...(filters.name === undefined ? {} : { 'filter[name]': filters.name }),
          ...(filters.status === undefined ? {} : { 'filter[status]': filters.status }),
          ...(filters.slug === undefined ? {} : { 'filter[slug]': filters.slug }),
        },
      },
    })

    return toPage(data, (resource) =>
      EnvironmentModel.fromResource(sameResource(resource), data?.included),
    )
  }
}
