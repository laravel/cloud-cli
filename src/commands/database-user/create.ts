import { Args, Flags } from '@oclif/core'
import { writeWarningJson } from '@laravel/baton/core'
import { cli } from '@laravel/baton/oclif'
import { CloudCommand } from '../../core/cloud-command.js'
import {
  askDatabases,
  askType,
  assignableType,
  databasesNamed,
} from '../../core/database-user-access.js'
import { CloudError } from '../../core/errors.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import {
  databaseNames,
  databaseUserTypeLabel,
  DatabaseUserModel,
} from '../../models/database-user.js'

export default class DatabaseUserCreate extends CloudCommand {
  static override description = 'Create a database user (its password is shown only once)'

  static override aliases = ['db-user:create']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
  }

  static override examples = cli(
    'database-user:create',
    'database-user:create my-cluster --username=app_reader --type=read_only --database=main',
  )

  static override flags = {
    username: Flags.string({
      description:
        'Lowercase letters, numbers and underscores, starting with a letter or underscore',
    }),
    type: Flags.string({ description: 'read_write or read_only (default: read_write)' }),
    database: Flags.string({
      description: 'A database ID or name the user may reach; repeat for several, omit for none',
      multiple: true,
    }),
  }

  static override jsonModel = DatabaseUserModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseUserCreate)
    const { ui, client, context } = await this.begin('Create Database User', flags)

    const form = this.form(ui, { flags, args })

    const cluster = await resolveDatabaseCluster(context, args.cluster)

    const user = await form.submit(async () => {
      const username = await form.field<string>('username', {
        prompt: (current) =>
          ui.text({ label: 'Username', defaultValue: current ?? '', required: true }),
      })

      const type = await form.field<string>('type', {
        prompt: (current) => askType(ui, current),
        fallback: () => 'read_write',
      })

      const databases = await form.field<string[]>('databases', {
        flag: 'database',
        prompt: (current) => askDatabases(ui, cluster, current ?? []),
        fallback: () => [],
      })

      const body = {
        username,
        type: assignableType(type),
        databases: databasesNamed(cluster, databases).map((database) => database.id),
      }

      return ui.spin('Creating database user...', async () => {
        const { data } = await client.POST('/databases/clusters/{database}/users', {
          params: { path: { database: cluster.id } },
          body,
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the created database user.')
        }

        // A write takes no `include`, so the databases come from what was sent.
        return {
          ...DatabaseUserModel.fromResource(data.data),
          databases: databasesNamed(cluster, body.databases),
        }
      })
    })

    if (this.jsonEnabled() && flags['show-sensitive'] !== true) {
      writeWarningJson(
        'The password is masked and cannot be fetched again. Pass --show-sensitive when creating a user to include it.',
      )
    }

    this.respond(user)

    ui.success(`Database user \`${user.username}\` created.`)

    // `--show-sensitive` governs what a script receives. A person is reading this, and it is the
    // only time the API ever sends the password.
    ui.details([
      { label: 'Username', value: user.username },
      { label: 'ID', value: user.id },
      { label: 'Password', value: user.password ?? '—' },
      { label: 'Permission', value: databaseUserTypeLabel(user.type) },
      { label: 'Databases', value: databaseNames(user.databases) || null },
    ])

    ui.warning('Save this password now. It will not be shown again.')
  }
}
