import { Args, Flags } from '@oclif/core'
import { cli } from '@laravel/baton/oclif'
import type { RequestBody } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import {
  askDatabases,
  askType,
  assignableType,
  databasesNamed,
} from '../../core/database-user-access.js'
import { CloudError } from '../../core/errors.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { resolveDatabaseUser } from '../../core/resolve-database-user.js'
import {
  databaseNames,
  databaseUserTypeLabel,
  DatabaseUserModel,
} from '../../models/database-user.js'
import type { DatabaseCluster, DatabaseUser } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

type Body = RequestBody<'/databases/clusters/{database}/users/{databaseUser}', 'patch'>

type Field = {
  key: 'type' | 'databases'
  flag: string
  label: string
  was: (user: DatabaseUser) => string
  /** How a value, given or answered, reads in the change report. */
  shows: (cluster: DatabaseCluster, value: string | string[]) => string
  ask: (
    ui: Ui,
    cluster: DatabaseCluster,
    user: DatabaseUser,
    current: string | string[] | undefined,
  ) => Promise<string | string[]>
  write: (body: Body, cluster: DatabaseCluster, value: string | string[]) => void
}

const asList = (value: string | string[]): string[] => (Array.isArray(value) ? value : [value])

const FIELDS: readonly Field[] = [
  {
    key: 'type',
    flag: 'type',
    label: 'Permission',
    was: (user) => databaseUserTypeLabel(user.type),
    shows: (_cluster, value) => databaseUserTypeLabel(String(value)),
    ask: (ui, _cluster, user, current) =>
      askType(ui, typeof current === 'string' ? current : user.type),
    write: (body, _cluster, value) => {
      body.type = assignableType(String(value))
    },
  },
  {
    key: 'databases',
    flag: 'database',
    label: 'Databases',
    was: (user) => databaseNames(user.databases) || 'None',
    shows: (cluster, value) => databaseNames(databasesNamed(cluster, asList(value))) || 'None',
    ask: (ui, cluster, user, current) =>
      askDatabases(
        ui,
        cluster,
        current === undefined ? user.databases.map((database) => database.id) : asList(current),
      ),
    write: (body, cluster, value) => {
      body.databases = databasesNamed(cluster, asList(value)).map((database) => database.id)
    },
  },
]

export default class DatabaseUserUpdate extends CloudCommand {
  static override description = "Update a database user's permission and database access"

  static override aliases = ['db-user:update']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    user: Args.string({ description: 'The database user ID or username' }),
  }

  static override examples = cli(
    'database-user:update',
    'database-user:update my-cluster app_reader --type=read_write',
    'database-user:update my-cluster app_reader --database=main --database=reports',
    'database-user:update my-cluster app_reader --no-databases',
  )

  static override flags = {
    type: Flags.string({ description: 'read_write or read_only' }),
    database: Flags.string({
      description:
        'A database ID or name the user may reach; repeat for several. Replaces the current access',
      multiple: true,
      exclusive: ['no-databases'],
    }),
    'no-databases': Flags.boolean({ description: 'Remove access to every database' }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = DatabaseUserModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseUserUpdate)
    const { ui, client, context } = await this.begin('Update Database User', flags)

    // `--no-databases` is how an empty list is said; an omitted `--database` is no answer at all.
    const given = {
      ...flags,
      database: flags['no-databases'] === true ? [] : flags.database,
    }
    const form = this.form(ui, { flags: given, args })

    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const user = await resolveDatabaseUser(context, args.user, { cluster, editable: true })

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      FIELDS,
      (field) => field.label,
    )

    for (const field of changing) {
      const passed = given[field.flag as keyof typeof given]

      if (typeof passed === 'string' || Array.isArray(passed)) {
        ui.change(field.label, field.was(user), field.shows(cluster, passed))
      }
    }

    await this.confirmUpdate(ui, 'database user', fromFlags)

    const updated = await form.submit(async () => {
      // The API replaces both on every update, so whatever is not changing goes as it is now.
      const body: Body = {
        type: assignableType(user.type),
        databases: user.databases.map((database) => database.id),
      }

      for (const field of changing) {
        field.write(
          body,
          cluster,
          await form.field<string | string[]>(field.key, {
            flag: field.flag,
            prompt: (current) => field.ask(ui, cluster, user, current),
          }),
        )
      }

      return ui.spin('Updating database user...', async () => {
        const { data } = await client.PATCH('/databases/clusters/{database}/users/{databaseUser}', {
          params: { path: { database: cluster.id, databaseUser: user.id } },
          body,
        })

        if (data === undefined) {
          throw new CloudError('Laravel Cloud did not return the updated database user.')
        }

        // A write takes no `include`, so the databases come from what was sent.
        return {
          ...DatabaseUserModel.fromResource(data.data),
          databases: databasesNamed(cluster, body.databases),
        }
      })
    })

    this.respond(updated)

    ui.success(`Database user \`${updated.username}\` updated.`)
  }
}
