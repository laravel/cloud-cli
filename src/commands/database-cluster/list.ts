import { CloudCommand } from '../../core/cloud-command.js'
import { fetchDatabaseClusters } from '../../core/resolve-database-cluster.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'

export default class DatabaseClusterList extends CloudCommand {
  static override description = 'List all database clusters'

  static override aliases = ['db-cluster:list']

  static override examples = [
    '<%= config.bin %> database-cluster:list',
    '<%= config.bin %> database-cluster:list --json --fields=id,name,region',
  ]

  static override jsonModel = DatabaseClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(DatabaseClusterList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Database Clusters')

    const client = await this.client(ui)

    const clusters = await ui.spin('Fetching databases...', () =>
      fetchDatabaseClusters({ client, ui, interactive: this.isInteractive }),
    )

    this.emitJsonAndExit(clusters)

    if (clusters.length === 0) {
      ui.warning('No databases found.')
      ui.outro()

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Type', 'Status', 'Region', 'Schemas'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Database cluster' }),
      rows: clusters.map((cluster) => [
        cluster.id,
        cluster.name,
        cluster.type,
        cluster.status,
        cluster.region,
        cluster.schemas.map((schema) => schema.name).join('\n'),
      ]),
    })

    ui.outro()

    if (chosen !== null) {
      const cluster = clusters[chosen]

      if (cluster !== undefined) {
        await this.config.runCommand('database-cluster:get', [cluster.id])
      }
    }
  }
}
