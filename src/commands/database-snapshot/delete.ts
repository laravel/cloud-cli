import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDatabaseSnapshot } from '../../core/resolve-database.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'

export default class DatabaseSnapshotDelete extends CloudCommand {
  static override description = 'Delete a database snapshot'

  static override aliases = ['db-snapshot:delete']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    snapshot: Args.string({ description: 'The snapshot ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database-snapshot:delete',
    '<%= config.bin %> database-snapshot:delete my-cluster nightly --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseSnapshotDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Delete Database Snapshot')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }

    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const snapshot = await resolveDatabaseSnapshot(context, args.snapshot, { cluster })

    await this.destroy(
      ui,
      {
        confirm: `Delete database snapshot \`${snapshot.name}\`?`,
        spinner: 'Deleting snapshot...',
        json: 'Snapshot deleted.',
        done: `Database snapshot \`${snapshot.name}\` deleted.`,
      },
      async () => {
        await client.DELETE('/database-snapshots/{databaseSnapshot}', {
          params: { path: { databaseSnapshot: snapshot.id } },
        })
      },
    )
  }
}
