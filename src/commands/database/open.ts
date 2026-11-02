import { Args } from '@oclif/core'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '@laravel/baton/oclif'
import { openUrl } from '../../core/open.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { resolveDatabase } from '../../core/resolve-database.js'
import type { Database, DatabaseCluster } from '../../models/types.js'
import { CloudError } from '../../core/errors.js'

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

  static override examples = cli('database:open', 'database:open main app')

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseOpen)
    const { ui, context } = await this.begin('Open Database Locally', flags)
    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const database = await resolveDatabase(context, args.database, { cluster })

    const { protocol } = connectionOf(cluster)

    // The URL goes to whatever the OS has registered for its scheme, so an unexpected one could
    // launch any handler on the machine rather than a database client.
    if (!PROTOCOLS.includes(protocol)) {
      throw new CloudError(
        `Could not open a \`${protocol}\` connection. Expected \`mysql\` or \`postgres\`.`,
      )
    }

    await openUrl(buildUrl(cluster, database))

    ui.success(`Database \`${database.name}\` opened.`)
  }
}

/** The protocols a Cloud database connection uses. Anything else is refused, not opened. */
const PROTOCOLS = ['mysql', 'postgres']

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
