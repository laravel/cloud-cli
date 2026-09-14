import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { fetchSnapshots } from '../../core/resolve-database.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'
import type { DatabaseCluster } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

/** What a restore is built from: one or the other, never both. */
type Source = { snapshotId?: string; pointInTime?: string }

export default class DatabaseRestoreCreate extends CloudCommand {
  static override description = 'Create a database restore from a snapshot or point-in-time'

  static override aliases = ['db-restore:create']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    name: Args.string({ description: 'The name of the restore' }),
  }

  static override examples = [
    '<%= config.bin %> database-restore:create',
    '<%= config.bin %> database-restore:create my-cluster restored --snapshot=snap-123',
  ]

  static override flags = {
    snapshot: Flags.string({ description: 'Snapshot ID to restore from' }),
    'point-in-time': Flags.string({ description: 'Point-in-time (ISO 8601) to restore to' }),
  }

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseRestoreCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Creating Database Restore')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const form = this.form(ui, { flags, args })

    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const source = await this.resolveSource(context, cluster, flags)

    const restored = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', defaultValue: current ?? '', required: true }),
      })

      return ui.spin('Creating restore...', () => createRestore(client, cluster.id, name, source))
    })

    this.emitJsonAndExit(restored)

    ui.success(`Database restore created: ${restored.name}`)
    ui.outro()
  }

  /**
   * A snapshot or a moment in time. Asked for only when neither flag was given — and a cluster
   * with no snapshots yet is not offered the choice at all.
   */
  private async resolveSource(
    context: ResolverContext,
    cluster: DatabaseCluster,
    flags: { snapshot?: string | undefined; 'point-in-time'?: string | undefined },
  ): Promise<Source> {
    const given: Source = {
      ...(flags.snapshot === undefined ? {} : { snapshotId: flags.snapshot }),
      ...(flags['point-in-time'] === undefined ? {} : { pointInTime: flags['point-in-time'] }),
    }

    if (given.snapshotId !== undefined || given.pointInTime !== undefined) {
      return given
    }

    if (!this.isInteractive) {
      throw new CloudError('Provide either --snapshot or --point-in-time.')
    }

    const { ui } = context
    const snapshots = await ui.spin('Fetching snapshots...', () =>
      fetchSnapshots(context, cluster.id),
    )

    if (snapshots.length === 0) {
      return { pointInTime: await askPointInTime(ui) }
    }

    const from = await ui.select({
      label: 'Restore from',
      options: [
        { value: 'snapshot', label: 'Restore from snapshot' },
        { value: 'point_in_time', label: 'Restore from point-in-time' },
      ],
    })

    if (from !== 'snapshot') {
      return { pointInTime: await askPointInTime(ui) }
    }

    return {
      snapshotId: await ui.select({
        label: 'Snapshot',
        options: snapshots.map((snapshot) => ({ value: snapshot.id, label: snapshot.name })),
      }),
    }
  }
}

const askPointInTime = (ui: Ui): Promise<string> =>
  ui.text({
    label: 'Point-in-time (ISO 8601)',
    required: true,
    placeholder: '2024-01-15T12:00:00Z',
  })

async function createRestore(
  client: CloudClient,
  clusterId: string,
  name: string,
  source: Source,
): Promise<DatabaseCluster> {
  const { data } = await client.POST('/databases/clusters/{database}/restore', {
    params: { path: { database: clusterId } },
    body: {
      name,
      ...(source.pointInTime === undefined ? {} : { restore_time: source.pointInTime }),
      ...(source.snapshotId === undefined ? {} : { database_snapshot_id: source.snapshotId }),
    },
  })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the restored database cluster.')
  }

  return DatabaseClusterModel.fromResource(data.data, data.included)
}
