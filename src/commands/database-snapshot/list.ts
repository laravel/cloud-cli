import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { listFlags } from '../../core/list-flags.js'
import { cli } from '../../core/examples.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { fetchSnapshots } from '../../core/resolve-database.js'
import { DatabaseSnapshotModel } from '../../models/database-snapshot.js'
import { dateTime } from '../../core/format.js'

export default class DatabaseSnapshotList extends CloudCommand {
  static override description = 'List database snapshots for a cluster'

  static override aliases = ['db-snapshot:list']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli('database-snapshot:list', 'database-snapshot:list --json')

  static override flags = { ...listFlags }

  static override jsonModel = DatabaseSnapshotModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseSnapshotList)
    const { ui, context } = await this.begin('Database Snapshots', flags)
    const cluster = await resolveDatabaseCluster(context, args.cluster)

    await this.browse(ui, (page) => fetchSnapshots(context, cluster.id, page), {
      label: 'Snapshot',
      fetching: 'Fetching snapshots...',
      empty: 'No snapshots found.',
      id: (snapshot) => snapshot.id,
      columns: {
        headers: ['ID', 'Name', 'Created At', 'Status'],
        row: (snapshot) => [
          snapshot.name,
          dateTime(snapshot.createdAt) ?? '—',
          snapshot.status ?? '—',
        ],
      },
      opens: 'database-snapshot:get',
      scope: [cluster.id],
    })
  }
}
