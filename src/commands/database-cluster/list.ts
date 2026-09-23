import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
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

  static override flags = { ...listFlags }

  static override jsonModel = DatabaseClusterModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { flags } = await this.parse(DatabaseClusterList)
    const { ui, context } = await this.begin('Database Clusters', flags)

    await this.browse(ui, (page) => fetchDatabaseClusters(context, page), {
      label: 'Database cluster',
      fetching: 'Fetching databases...',
      empty: 'No databases found.',
      id: (cluster) => cluster.id,
      columns: DATABASE_CLUSTER_COLUMNS,
      opens: 'database-cluster:get',
    })
  }
}
