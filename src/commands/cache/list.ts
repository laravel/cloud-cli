import { CloudCommand } from '../../core/cloud-command.js'
import { fetchCaches } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { OrganizationModel } from '../../models/organization.js'

export default class CacheList extends CloudCommand {
  static override description = 'List all caches'

  static override examples = [
    '<%= config.bin %> cache:list',
    '<%= config.bin %> cache:list --json --fields=id,name,region',
  ]

  static override jsonModel = CacheModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(CacheList)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Caches')

    const context = { client, ui, interactive: this.isInteractive }

    // Caches belong to the organisation rather than an application, so it is named up front.
    const { data } = await client.GET('/meta/organization')

    if (data !== undefined) {
      ui.answered('Organization', OrganizationModel.fromResource(data.data).name)
    }

    const caches = await ui.spin('Fetching caches...', () => fetchCaches(context))

    this.emitJsonAndExit(caches)

    if (caches.length === 0) {
      ui.warning('No caches found.')
      ui.outro()

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Type', 'Status', 'Region', 'Size'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Cache' }),
      rows: caches.map((cache) => [
        cache.id,
        cache.name,
        cache.type,
        cache.status,
        cache.region,
        cache.size,
      ]),
    })

    ui.outro()

    if (chosen !== null) {
      const cache = caches[chosen]

      if (cache !== undefined) {
        await this.config.runCommand('cache:get', [cache.id])
      }
    }
  }
}
