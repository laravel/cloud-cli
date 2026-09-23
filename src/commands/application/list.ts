import { CloudCommand } from '../../core/cloud-command.js'

import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { APPLICATION_COLUMNS, fetchApplications } from '../../core/resolvers.js'
import { ApplicationModel } from '../../models/application.js'

export default class ApplicationList extends CloudCommand {
  static override description = 'List all applications'

  static override aliases = ['app:list']

  static override examples = cli(
    'application:list',
    'application:list --json --fields=id,name,region',
  )

  static override flags = { ...listFlags }

  static override jsonModel = ApplicationModel
  static override jsonModelIsCollection = true

  /**
   * Narrower than the resource-level default: no `defaultEnvironment`, so `defaultEnvironmentId`
   * comes back null here. `--fields=defaultEnvironmentId` has always behaved that way and callers
   * rely on it; `application:get` is where that field is populated.
   */
  static readonly includes = ['organization', 'environments'] as const

  async run(): Promise<void> {
    const { flags } = await this.parse(ApplicationList)
    const { ui, client } = await this.begin('Applications', flags)

    await this.browse(
      ui,
      (page, name) => fetchApplications(client, page, { name }, ApplicationList.includes),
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
