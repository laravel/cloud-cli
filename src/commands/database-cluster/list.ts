import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags, cli } from '@laravel/baton/oclif'
import {
  DATABASE_CLUSTER_COLUMNS,
  fetchDatabaseClusters,
} from '../../core/resolve-database-cluster.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'
import { filterFlag, filterValue } from '../../core/list-filters.js'
import { databaseStatusValues, databaseTypeValues } from '../../api/schema.js'

export default class DatabaseClusterList extends CloudCommand {
  static override description = 'List all database clusters'

  static override aliases = ['db-cluster:list']

  static override examples = cli(
    'database-cluster:list',
    'database-cluster:list --type=neon_serverless_postgres --json --fields=id,name,region',
  )

  static override flags = {
    ...listFlags,
    name: filterFlag('name'),
    type: filterFlag('type', databaseTypeValues),
    region: filterFlag('region'),
    status: filterFlag('status', databaseStatusValues),
  }

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { flags } = await this.parse(DatabaseClusterList)
    const filters = {
      name: filterValue('name', flags.name),
      type: filterValue('type', flags.type, databaseTypeValues),
      region: filterValue('region', flags.region),
      status: filterValue('status', flags.status, databaseStatusValues),
    }

    const { ui, context } = await this.begin('Database Clusters', flags)

    const fetchPage = (page: number, name?: string) =>
      fetchDatabaseClusters(context, page, { ...filters, name: name ?? filters.name })

    await this.browse(ui, fetchPage, {
      label: 'Database cluster',
      fetching: 'Fetching databases...',
      filtersByName: true,
      empty: 'No databases found.',
      id: (cluster) => cluster.id,
      columns: DATABASE_CLUSTER_COLUMNS,
      opens: 'database-cluster:get',
    })
  }
}
