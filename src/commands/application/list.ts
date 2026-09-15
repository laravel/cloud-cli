import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { APPLICATION_COLUMNS } from '../../core/resolvers.js'
import { ApplicationModel } from '../../models/application.js'
import type { Application } from '../../models/types.js'

export default class ApplicationList extends CloudCommand {
  static override description = 'List all applications'

  static override aliases = ['app:list']

  static override examples = [
    '<%= config.bin %> application:list',
    '<%= config.bin %> application:list --json --fields=id,name,region',
  ]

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

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Applications')

    const client = await this.client(ui)

    const applications = await ui.spin('Fetching applications...', () =>
      this.fetchApplications(client),
    )

    this.emitJsonAndExit(applications)

    if (applications.length === 0) {
      ui.warning('No applications found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: APPLICATION_COLUMNS.headers,
      // Collapses to the same box `application:get` opens with: name, id trailing.
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Application' }),
      rows: applications.map((application) => [
        application.id,
        ...APPLICATION_COLUMNS.row(application),
      ]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    // Selecting a row opens it.
    if (chosen !== null) {
      const application = applications[chosen]

      if (application !== undefined) {
        await this.config.runCommand('application:get', [application.id])
      }
    }
  }

  protected async fetchApplications(client: CloudClient): Promise<Application[]> {
    const { data } = await client.GET('/applications', {
      params: { query: { include: [...ApplicationList.includes] } },
    })

    if (data === undefined) {
      return []
    }

    return data.data.map((resource) => ApplicationModel.fromResource(resource, data.included))
  }
}
