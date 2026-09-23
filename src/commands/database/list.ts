import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { fetchDatabases } from '../../core/resolve-database.js'
import { DatabaseModel } from '../../models/database.js'
import { dateTime } from '../../core/format.js'

export default class DatabaseList extends CloudCommand {
  static override description = 'List all databases (schemas) in a database cluster'

  static override aliases = ['db:list']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli('database:list', 'database:list --json')

  static override flags = { ...listFlags }

  static override jsonModel = DatabaseModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseList)
    const { ui, context } = await this.begin('Databases', flags)
    const cluster = await resolveDatabaseCluster(context, args.cluster)

    await this.browse(ui, (page) => fetchDatabases(context, cluster.id, page), {
      label: 'Database',
      fetching: 'Fetching databases...',
      empty: 'No databases found.',
      id: (database) => database.id,
      columns: {
        headers: ['ID', 'Name', 'Status', 'Created At'],
        row: (database) => [
          database.name,
          database.status ?? '—',
          dateTime(database.createdAt) ?? '—',
        ],
      },
      opens: 'database:get',
      scope: [cluster.id],
    })
  }
}
