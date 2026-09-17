import { Args, Flags } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { fetchDatabases } from '../../core/resolve-database.js'

/** The API asks for a moment between deletes; this is how long it is given. */
const PAUSE_MS = 5000

export default class DatabaseClusterDelete extends CloudCommand {
  static override description = 'Delete a database cluster'

  static override aliases = ['db-cluster:delete']

  static override args = {
    database: Args.string({ description: 'The database ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database-cluster:delete',
    '<%= config.bin %> database-cluster:delete my-cluster --force',
  ]

  static override flags = {
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseClusterDelete)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Delete Database Cluster')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const form = this.form(ui, { flags, args })

    const cluster = await resolveDatabaseCluster(context, args.database)

    const schemas = await ui.spin('Fetching database cluster schemas...', () =>
      fetchDatabases(context, cluster.id),
    )

    if (schemas.length > 0) {
      ui.dataList([['Schemas', schemas.map((schema) => schema.name)]])
    }

    await this.confirmDestructive(
      ui,
      `Delete database cluster \`${cluster.name}\`${schemas.length > 0 ? ' and schemas' : ''}?`,
    )

    // Every schema goes first, then the cluster. Each is its own retry loop: the API answers
    // "please wait" while the previous delete settles, and that is worth waiting out rather than
    // reporting as a failure.
    const pleaseWait = (errors: { messageContains: (f: string, n: string) => boolean }): boolean =>
      errors.messageContains('global', 'please wait')

    for (const schema of schemas) {
      await form.submit(
        async (errors) => {
          if (pleaseWait(errors)) {
            ui.info('Waiting a few seconds...')
            await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
          }

          await ui.spin(`Deleting schema \`${schema.name}\`...`, async () => {
            await client.DELETE('/databases/clusters/{database}/databases/{schema}', {
              params: { path: { database: cluster.id, schema: schema.id } },
            })
          })
        },
        { shouldRetry: pleaseWait },
      )
    }

    await form.submit(
      async (errors) => {
        if (pleaseWait(errors)) {
          ui.info('Waiting a few seconds...')
          await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
        }

        await ui.spin('Deleting database cluster...', async () => {
          await client.DELETE('/databases/clusters/{database}', {
            params: { path: { database: cluster.id } },
          })
        })
      },
      { shouldRetry: pleaseWait },
    )

    this.emitJsonAndExit('Database cluster deleted.')

    ui.success(`Database cluster \`${cluster.name}\` deleted.`)
  }
}
