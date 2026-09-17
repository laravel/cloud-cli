import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import {
  DATABASE_CLUSTER_COLUMNS,
  fetchDatabaseClusters,
} from '../../core/resolve-database-cluster.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'

export default class DatabaseClusterList extends CloudCommand {
  static override description = 'List all database clusters'

  static override aliases = ['db-cluster:list']

  static override examples = cli(
    'database-cluster:list',
    'database-cluster:list --json --fields=id,name,region',
  )

  static override jsonModel = DatabaseClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(DatabaseClusterList)
    const { ui, context } = await this.begin('Database Clusters', flags)

    const clusters = await ui.spin('Fetching databases...', () => fetchDatabaseClusters(context))

    this.emitJsonAndExit(clusters)

    if (clusters.length === 0) {
      ui.warning('No databases found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: DATABASE_CLUSTER_COLUMNS.headers,
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Database cluster' }),
      rows: clusters.map((cluster) => [cluster.id, ...DATABASE_CLUSTER_COLUMNS.row(cluster)]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const cluster = clusters[chosen]

      if (cluster !== undefined) {
        await this.config.runCommand('database-cluster:get', [cluster.id])
      }
    }
  }
}
