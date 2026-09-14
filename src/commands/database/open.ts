import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { openUrl } from '../../core/open.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { resolveDatabase } from '../../core/resolve-database.js'
import type { Database, DatabaseCluster } from '../../models/types.js'

/**
 * Hands the cluster's connection string to whatever the desktop has registered for `mysql://` or
 * `postgres://` — TablePlus, Sequel Ace and the rest all claim one.
 */
export default class DatabaseOpen extends CloudCommand {
  static override description = 'Open database locally'

  static override aliases = ['db:open']

  static override args = {
    cluster: Args.string({ description: 'The database cluster ID or name' }),
    database: Args.string({ description: 'The database ID or name' }),
  }

  static override examples = [
    '<%= config.bin %> database:open',
    '<%= config.bin %> database:open main app',
  ]

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseOpen)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Open Database Locally')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const database = await resolveDatabase(context, args.database, { cluster })

    const { hostname, port } = connectionOf(cluster)

    ui.info(
      `Opening database "${database.name}" on "${hostname}:${port}" (cluster: ${cluster.name})`,
    )

    await openUrl(buildUrl(cluster, database))

    ui.success(`Opened ${database.name}`)
    ui.outro()
  }
}

type Connection = {
  protocol: string
  username: string
  password: string
  hostname: string
  port: string
}

const connectionOf = (cluster: DatabaseCluster): Connection => {
  const at = (key: string): string => {
    const value = cluster.connection[key]

    return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
  }

  return {
    protocol: at('protocol'),
    username: at('username'),
    password: at('password'),
    hostname: at('hostname'),
    port: at('port'),
  }
}

function buildUrl(cluster: DatabaseCluster, database: Database): string {
  const { protocol, username, password, hostname, port } = connectionOf(cluster)

  // What the desktop clients read to label the connection once it is open.
  const query = new URLSearchParams({ Name: cluster.name, Environment: 'Laravel Cloud' })

  return `${protocol}://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${hostname}:${port}/${database.name}?${query.toString().replaceAll('+', '%20')}`
}
