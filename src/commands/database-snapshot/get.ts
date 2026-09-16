import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { fetchSnapshot, resolveDatabaseSnapshot } from '../../core/resolve-database.js'
import { DatabaseSnapshotModel } from '../../models/database-snapshot.js'
import { timestamp } from '../../core/format.js'

export default class DatabaseSnapshotGet extends CloudCommand {
  static override description = 'Get database snapshot details'

  static override aliases = ['db-snapshot:get']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    snapshot: Args.string({ description: 'The snapshot ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database-snapshot:get',
    '<%= config.bin %> database-snapshot:get my-cluster nightly --json',
  ]

  static override jsonModel = DatabaseSnapshotModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseSnapshotGet)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Database Snapshot Details')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const resolved = await resolveDatabaseSnapshot(context, args.snapshot, {
      cluster: args.cluster,
      announce: false,
    })

    // Resolving may only have listed it, and a listed snapshot carries no status.
    const snapshot =
      (await ui.spin('Fetching snapshot...', () => fetchSnapshot(context, resolved.id))) ?? resolved

    this.emitJsonAndExit(snapshot)

    ui.dataList([
      ['Name', snapshot.name],
      ['ID', snapshot.id],
      ['Created At', timestamp(snapshot.createdAt)],
      ['Status', snapshot.status ?? '—'],
    ])
  }
}
