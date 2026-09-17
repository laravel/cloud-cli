import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { fetchSnapshot, resolveDatabaseSnapshot } from '../../core/resolve-database.js'
import { DatabaseSnapshotModel } from '../../models/database-snapshot.js'
import { bytes, timestamp } from '../../core/format.js'

export default class DatabaseSnapshotGet extends CloudCommand {
  static override description = 'Get database snapshot details'

  static override aliases = ['db-snapshot:get']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    snapshot: Args.string({ description: 'The snapshot ID or name' }),
  }

  static override examples = cli(
    'database-snapshot:get',
    'database-snapshot:get my-cluster nightly --json',
  )

  static override jsonModel = DatabaseSnapshotModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseSnapshotGet)
    const { ui, context } = await this.begin('Database Snapshot Details', flags)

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
      ['Description', snapshot.description],
      ['Type', snapshot.type],
      ['Status', snapshot.status],
      ['Size', snapshot.storageBytes === null ? null : bytes(snapshot.storageBytes)],
      ['Point-in-time Recovery', pointInTime(snapshot.pitrEnabled)],
      // The window a point-in-time restore may land in runs from this snapshot to here, so it
      // says nothing on a snapshot that keeps no window.
      ...(snapshot.pitrEnabled === true
        ? ([['Recoverable Until', timestamp(snapshot.pitrEndsAt)]] as const)
        : []),
      ['Completed At', timestamp(snapshot.completedAt)],
      ['Created At', timestamp(snapshot.createdAt)],
    ])
  }
}

const pointInTime = (enabled: boolean | null): string | null =>
  enabled === null ? null : enabled ? 'Enabled' : 'Disabled'
