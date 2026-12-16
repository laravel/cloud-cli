import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { fetchSnapshots } from '../../core/resolve-database.js'
import type { ResolverContext } from '../../core/resolvers.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'
import type { DatabaseCluster } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { allOf } from '@laravel/baton/core'
import { cloud } from '../../core/laravel-cli.js'

/** What a restore is built from: one or the other, never both. */
type Source = { snapshotId?: string; pointInTime?: string }

export default class DatabaseRestoreCreate extends CloudCommand {
  static override description = 'Create a database restore from a snapshot or point-in-time'

  static override aliases = ['db-restore:create']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    name: Args.string({ description: 'The name of the restore' }),
  }

  static override examples = cli(
    'database-restore:create',
    'database-restore:create my-cluster restored --snapshot=snap-123',
  )

  static override flags = {
    snapshot: Flags.string({ description: 'Snapshot ID to restore from' }),
    'point-in-time': Flags.string({ description: 'Point-in-time (ISO 8601) to restore to' }),
  }

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseRestoreCreate)
    const { ui, client, context } = await this.begin('Create Database Restore', flags)
    const form = this.form(ui, { flags, args })

    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const source = await this.resolveSource(context, cluster, flags)

    const restored = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', defaultValue: current ?? '', required: true }),
      })

      return ui.spin('Creating database restore...', () =>
        createRestore(client, cluster.id, name, source),
      )
    })

    this.respond(restored)

    ui.success(`Database restore \`${restored.name}\` created.`)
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
      allOf((page) => fetchSnapshots(context, cluster.id, page), 'snapshots'),
    )

    // A cluster that keeps no point-in-time history is never offered the choice: the API would
    // reject the restore, and a question with one real answer is not a question.
    const pitr = cluster.supportsPitr === true

    if (snapshots.length === 0) {
      if (!pitr) {
        throw new CloudError(
          `${cluster.name} has no snapshots to restore from, and keeps no point-in-time history. Take one with \`${cloud()} database-snapshot:create\`.`,
          { code: 'resource_not_found', tone: 'warning' },
        )
      }

      return { pointInTime: await askPointInTime(ui, cluster) }
    }

    const from = pitr
      ? await ui.select({
          label: 'Restore from',
          options: [
            { value: 'snapshot', label: 'Restore from snapshot' },
            { value: 'point_in_time', label: 'Restore from point-in-time' },
          ],
        })
      : 'snapshot'

    if (from !== 'snapshot') {
      return { pointInTime: await askPointInTime(ui, cluster) }
    }

    return {
      snapshotId: await ui.select({
        label: 'Snapshot',
        options: snapshots.map((snapshot) => ({ value: snapshot.id, label: snapshot.name })),
      }),
    }
  }
}

/**
 * How far back the picker may go.
 *
 * The cluster says where its history starts. Without that, the retention it was configured with
 * is the closest the CLI can get: generous at the far end, since a cluster younger than its
 * retention has less history than this. The API decides.
 */
function restoreWindow(cluster: DatabaseCluster): { earliest: Date; latest: Date } | null {
  const days = Number(cluster.config.retention_days)

  // Zero is a real setting, not a missing one — the Dev preset ships it — and it means there is no
  // history to restore from. Offering a picker that cannot produce an answer the API will take is
  // worse than saying so.
  if (!Number.isFinite(days) || days <= 0) {
    return null
  }

  const latest = new Date()
  const reported =
    cluster.earliestRestoreTime === null ? Number.NaN : Date.parse(cluster.earliestRestoreTime)

  return {
    earliest: Number.isNaN(reported)
      ? new Date(latest.getTime() - days * 86_400_000)
      : new Date(reported),
    latest,
  }
}

async function askPointInTime(ui: Ui, cluster: DatabaseCluster): Promise<string> {
  const window = restoreWindow(cluster)

  if (window === null) {
    throw new CloudError(
      `${cluster.name} keeps no point-in-time history. Set a retention period with \`${cloud()} database-cluster:update\`, or restore from a snapshot.`,
      { code: 'resource_not_found', tone: 'warning' },
    )
  }

  // Named, because the bound is the cluster's own setting and nothing else on screen says so.
  const retention = Number(cluster.config.retention_days)

  return (
    await ui.dateTime({
      label: 'Point-in-time',
      ...window,
      hint: `↓ earlier · ↑ later · ←→ move · ${retention} ${retention === 1 ? 'day' : 'days'} of retention`,
      // Cloud's timestamps are all UTC, so the one typed in here has to be too.
      utc: true,
    })
  ).toISOString()
}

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
