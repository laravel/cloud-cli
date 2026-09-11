import { CloudCommand } from '../../core/cloud-command.js'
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
   * What the PHP command asks for, which is narrower than the resource-level default. Notably it
   * omits `defaultEnvironment`, so `defaultEnvironmentId` comes back null here — keeping that
   * means `--fields=defaultEnvironmentId` behaves as it does today.
   */
  static readonly includes = ['organization', 'environments'] as const

  async run(): Promise<void> {
    const { flags } = await this.parse(ApplicationList)

    this.parsedFlags = flags

    const applications = await this.fetchApplications()

    this.emitJsonAndExit(applications)

    // Human rendering lands with the UI layer.
  }

  protected async fetchApplications(): Promise<Application[]> {
    const client = this.client()

    const { data } = await client.GET('/applications', {
      params: { query: { include: [...ApplicationList.includes] } },
    })

    if (data === undefined) {
      return []
    }

    return data.data.map((resource) => ApplicationModel.fromResource(resource, data.included))
  }
}
