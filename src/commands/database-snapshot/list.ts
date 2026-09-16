import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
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

  static override examples = [
    '<%= config.bin %> database-snapshot:list',
    '<%= config.bin %> database-snapshot:list --json',
  ]

  static override jsonModel = DatabaseSnapshotModel
  static override jsonModelIsCollection = true

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseSnapshotList)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Database Snapshots')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const cluster = await resolveDatabaseCluster(context, args.cluster)

    const snapshots = await ui.spin('Fetching snapshots...', () =>
      fetchSnapshots(context, cluster.id),
    )

    this.emitJsonAndExit(snapshots)

    if (snapshots.length === 0) {
      ui.warning('No snapshots found.')

      return
    }

    const chosen = await ui.dataTable({
      headers: ['ID', 'Name', 'Created At', 'Status'],
      describe: (row) => ({ value: row[1] ?? '', info: row[0], title: 'Snapshot' }),
      rows: snapshots.map((snapshot) => [
        snapshot.id,
        snapshot.name,
        dateTime(snapshot.createdAt) ?? '—',
        snapshot.status ?? '—',
      ]),
      // The detail view below says all this again; the collapsed box would be noise.
      announce: false,
    })

    if (chosen !== null) {
      const snapshot = snapshots[chosen]

      if (snapshot !== undefined) {
        await this.config.runCommand('database-snapshot:get', [cluster.id, snapshot.id])
      }
    }
  }
}
