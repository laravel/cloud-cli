import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { CloudError } from '../../core/errors.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseModel } from '../../models/database.js'

const NAME = /^[a-z0-9_-]+$/

export default class DatabaseCreate extends CloudCommand {
  static override description = 'Create a new database (schema) in a database cluster'

  static override aliases = ['db:create']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database:create',
    '<%= config.bin %> database:create my-cluster --name=reporting',
  ]

  static override flags = {
    name: Flags.string({ description: 'Database (schema) name' }),
  }

  static override jsonModel = DatabaseModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    const client = await this.client(ui)

    ui.intro('Create Database')

    const form = this.form(ui, { flags, args })

    const cluster = await resolveDatabaseCluster(
      { client, ui, interactive: this.isInteractive },
      args.cluster,
    )

    const database = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Database name',
            defaultValue: current ?? '',
            required: true,
            validate: (value) => {
              if (!NAME.test(value)) {
                return 'Must contain only lowercase letters, numbers, hyphens and underscores'
              }

              if (value.length < 3) {
                return 'Must be at least 3 characters'
              }

              return value.length > 40 ? 'Must be less than 40 characters' : undefined
            },
          }),
      })

      return ui.spin('Creating database...', async () => {
        const { data } = await client.POST('/databases/clusters/{database}/databases', {
          params: { path: { database: cluster.id } },
          body: { name },
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created database.')
        }

        return DatabaseModel.fromResource(data.data)
      })
    })

    this.emitJsonAndExit(database)

    ui.success(`Database created: ${database.name}`)
    ui.outro()
  }
}
