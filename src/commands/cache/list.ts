import { CloudCommand } from '../../core/cloud-command.js'
import { CACHE_COLUMNS, fetchCaches } from '../../core/resolve-cache.js'
import { CacheModel } from '../../models/cache.js'
import { announceOrganization } from '../../core/resolvers.js'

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

    ui.intro('Caches')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    await announceOrganization(context)

    const caches = await ui.spin('Fetching caches...', () => fetchCaches(context))

    this.emitJsonAndExit(caches)

    if (caches.length === 0) {
      ui.warning('No caches found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: CACHE_COLUMNS.headers,
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Cache' }),
      rows: caches.map((cache) => [cache.id, ...CACHE_COLUMNS.row(cache)]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const cache = caches[chosen]

      if (cache !== undefined) {
        await this.config.runCommand('cache:get', [cache.id])
      }
    }
  }
}
