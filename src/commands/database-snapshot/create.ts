import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { CloudError } from '../../core/errors.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseSnapshotModel } from '../../models/database-snapshot.js'

export default class DatabaseSnapshotCreate extends CloudCommand {
  static override description = 'Create a database snapshot'

  static override aliases = ['db-snapshot:create']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override flags = {
    name: Flags.string({ description: 'Snapshot name (up to 100 characters)' }),
    description: Flags.string({ description: 'Snapshot description (3 to 40 characters)' }),
  }

  static override examples = cli(
    'database-snapshot:create',
    'database-snapshot:create my-cluster --name=before-migration',
  )

  static override jsonModel = DatabaseSnapshotModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseSnapshotCreate)
    const { ui, client, context } = await this.begin('Create Database Snapshot', flags)

    const form = this.form(ui, { flags, args })

    const cluster = await resolveDatabaseCluster(context, args.cluster)

    const snapshot = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Name',
            defaultValue: current ?? '',
            required: true,
            validate: (value) =>
              value.length > 100 ? 'Must be 100 characters or fewer' : undefined,
          }),
      })

      const description = await form.field<string>('description', {
        prompt: (current) =>
          ui.textarea({
            label: 'Description',
            placeholder: 'Optional',
            defaultValue: current ?? '',
            validate: (value) =>
              value === '' || (value.length >= 3 && value.length <= 40)
                ? undefined
                : 'Must be between 3 and 40 characters',
          }),
        fallback: () => '',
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

    this.respond(snapshot)

    ui.success(`Database snapshot \`${snapshot.name}\` created.`)
  }
}
