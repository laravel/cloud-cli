import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { announceOrganization } from '../../core/resolvers.js'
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
   * What the PHP command asks for, which is narrower than the resource-level default. It omits
   * `defaultEnvironment`, so `defaultEnvironmentId` comes back null here — keeping that means
   * `--fields=defaultEnvironmentId` behaves as it does today.
   */
  static readonly includes = ['organization', 'environments'] as const

  async run(): Promise<void> {
    const { flags } = await this.parse(ApplicationList)

    this.parsedFlags = flags

    const ui = await this.ui()

    // Before the intro, as in the PHP: picking a token is picking an organisation, and with
    // several stored that is a prompt, which belongs above the line that opens the command.
    const client = await this.client(ui)

    ui.intro('Applications')

    await announceOrganization({ client, ui, interactive: this.isInteractive })

    const applications = await ui.spin('Fetching applications...', () =>
      this.fetchApplications(client),
    )

    this.emitJsonAndExit(applications)

    if (applications.length === 0) {
      ui.warning('No applications found.')
      ui.outro()

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Region', 'Repository'],
      // Collapses to the same box `application:get` opens with: name, id trailing.
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Application' }),
      rows: applications.map((application) => [
        application.id,
        application.name,
        application.region,
        application.repositoryFullName ?? '—',
      ]),
    })

    ui.outro()

    // Selecting a row opens it, the way the PHP table's ENTER action does.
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
