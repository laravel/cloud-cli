import { CloudCommand } from '../../core/cloud-command.js'

import { listFlags, cli } from '@laravel/baton/oclif'
import { APPLICATION_COLUMNS, fetchApplications } from '../../core/resolvers.js'
import { ApplicationModel } from '../../models/application.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { cloudRegionValues } from '../../api/schema.js'

export default class ApplicationList extends CloudCommand {
  static override description = 'List all applications'

  static override aliases = ['app:list']

  static override examples = cli(
    'application:list',
    'application:list --json --fields=id,name,region',
  )

  static override flags = {
    ...listFlags,
    name: filterFlag('name'),
    region: filterFlag('region', cloudRegionValues),
    slug: filterFlag('slug'),
  }

  static override jsonModel = ApplicationModel

  /**
   * Narrower than the resource-level default: no `defaultEnvironment`, so `defaultEnvironmentId`
   * comes back null here. `--fields=defaultEnvironmentId` has always behaved that way and callers
   * rely on it; `application:get` is where that field is populated.
   */
  static readonly includes = ['organization', 'environments'] as const

  async run(): Promise<void> {
    const { flags } = await this.parse(ApplicationList)
    const { ui, client } = await this.begin('Applications', flags)

    const name = filterValue('name', flags.name)
    const region = filterValue('region', flags.region, cloudRegionValues)
    const slug = filterValue('slug', flags.slug)

    await this.browse(
      ui,
      (page, search) =>
        fetchApplications(
          client,
          page,
          { name: search ?? name, region, slug },
          ApplicationList.includes,
        ),
      {
        label: 'Application',
        fetching: 'Fetching applications...',
        filtersByName: true,
        empty: 'No applications found.',
        id: (application) => application.id,
        columns: APPLICATION_COLUMNS,
        opens: 'application:get',
      },
    )
  }
}
