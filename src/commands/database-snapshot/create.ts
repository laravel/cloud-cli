import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseSnapshotModel } from '../../models/database-snapshot.js'

export default class DatabaseSnapshotCreate extends CloudCommand {
  static override description = 'Create a database snapshot'

  static override aliases = ['db-snapshot:create']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database-snapshot:create',
    '<%= config.bin %> database-snapshot:create my-cluster',
  ]

  static override jsonModel = DatabaseSnapshotModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseSnapshotCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Create Database Snapshot')

    const client = await this.client(ui)

    const form = this.form(ui, { flags, args })

    const cluster = await resolveDatabaseCluster(
      { client, ui, interactive: this.isInteractive },
      args.cluster,
    )

    const snapshot = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({ label: 'Name', defaultValue: current ?? '', required: true }),
      })

      const description = await form.field<string>('description', {
        prompt: (current) => ui.textarea({ label: 'Description', defaultValue: current ?? '' }),
      })

      return ui.spin('Creating database snapshot...', async () => {
        const { data } = await client.POST('/databases/clusters/{database}/snapshots', {
          params: { path: { database: cluster.id } },
          body: { name, ...(description === '' ? {} : { description }) },
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created snapshot.')
        }

        return DatabaseSnapshotModel.fromResource(data.data)
      })
    })

    this.emitJsonAndExit(snapshot)

    ui.success(`Database snapshot \`${snapshot.name}\` created.`)
  }
}
