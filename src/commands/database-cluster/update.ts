import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { asClusterConfig } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { cli } from '../../core/examples.js'
import { askConfigField, updateKind } from '../../core/database-config.js'
import type { DatabaseConfigField } from '../../core/database-types.js'
import {
  coerceConfigValue,
  configFieldLabel,
  fetchDatabaseTypes,
} from '../../core/database-types.js'
import { resolveDatabaseCluster } from '../../core/resolve-database-cluster.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'
import type { DatabaseCluster } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'
import { booleanFlag } from '../../core/booleans.js'
import { databaseDeploymentOptionValues } from '../../api/schema.js'

/**
 * Which settings a cluster has is the API's business, not ours: the fields, their types and their
 * bounds all come from `config_schema`. The flags below are the ones the engines have today, and
 * a field the CLI has no flag for can still be changed through the multiselect.
 */
export default class DatabaseClusterUpdate extends CloudCommand {
  static override description = 'Update a database cluster'

  static override aliases = ['db-cluster:update']

  static override args = {
    cluster: Args.string({ description: 'The cluster ID or name' }),
  }

  static override examples = cli(
    'database-cluster:update',
    'database-cluster:update my-cluster --storage=50',
  )

  static override flags = {
    size: Flags.string({ description: 'Instance size' }),
    storage: Flags.string({ description: 'Storage in GB' }),
    'retention-days': Flags.string({ description: 'Days to keep automatic backups (0-30)' }),
    'is-public': booleanFlag({
      description:
        'Enable a public endpoint, so the database is reachable from outside Laravel Cloud',
    }),
    'uses-scheduled-snapshots': booleanFlag({
      description: 'Take a backup automatically every day (Laravel MySQL)',
    }),
    'cu-min': Flags.string({ description: 'Minimum compute units (Neon)' }),
    'cu-max': Flags.string({ description: 'Maximum compute units (Neon)' }),
    'suspend-seconds': Flags.string({ description: 'Seconds before scale to zero (Neon)' }),
    'uses-pitr': booleanFlag({
      description: 'Keep point-in-time recovery, to restore to any moment in the retention period',
    }),
    'maintenance-window': Flags.string({
      description:
        'When automated maintenance may run, in UTC, 30 or 60 minutes long, e.g. sun:06:00-sun:06:30',
    }),
    'deployment-option': Flags.string({
      description: `Deployment option (${databaseDeploymentOptionValues.join(', ')})`,
    }),
    force: Flags.boolean({ description: 'Skip confirmation' }),
  }

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseClusterUpdate)
    const { ui, client, context } = await this.begin('Update Database Cluster', flags)
    const form = this.form(ui, { flags, args })
    const given = flags as Record<string, unknown>

    const cluster = await resolveDatabaseCluster(context, args.cluster)
    const types = await ui.spin('Fetching database types...', () => fetchDatabaseTypes(context))
    const type = types.find((candidate) => candidate.type === cluster.type)

    const settings = (type?.configSchema ?? []).map((field) => ({
      key: `config.${field.name}`,
      flag: field.name.replaceAll('_', '-'),
      label: configFieldLabel(field.name),
      was: currentValue(cluster, field),
      field,
    }))

    const { fields: changing, fromFlags } = await this.fieldsToChange(
      ui,
      given,
      settings,
      (setting) => setting.label,
    )

    for (const setting of changing) {
      const passed = given[setting.flag]

      if (typeof passed === 'string') {
        this.reportChange(ui, setting.label, setting.was === '' ? null : setting.was, passed)
      }
    }

    await this.confirmUpdate(ui, 'database cluster', fromFlags)

    const updated = await form.submit(async () => {
      // Everything the cluster already has, with only what is changing written over it.
      const config = { ...cluster.config }

      for (const setting of changing) {
        const value = await form.field<string>(setting.key, {
          flag: setting.flag,
          prompt: (current) =>
            askConfigField(ui, setting.field, {
              kind: updateKind(setting.field),
              label: setting.label,
              defaultValue: current ?? setting.was,
              required: true,
            }),
        })

        config[setting.field.name] = coerceConfigValue(setting.field, value)
      }

      return ui.spin('Updating database cluster...', () =>
        update(client, ui, cluster.id, config, this.isInteractive),
      )
    })

    this.emitJsonAndExit(updated)

    ui.success(`Database cluster \`${updated.name}\` updated.`)
  }
}

/** What the cluster has now, falling back to the schema's example when it carries nothing. */
function currentValue(cluster: DatabaseCluster, field: DatabaseConfigField): string {
  const value = cluster.config[field.name]

  if (typeof value === 'string') {
    return value
  }

  // Anything the schema describes is a scalar; a nested object is not something to prefill with.
  return typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : (field.example ?? '')
}

async function update(
  client: CloudClient,
  ui: Ui,
  id: string,
  config: Record<string, unknown>,
  interactive: boolean,
): Promise<DatabaseCluster> {
  await client.PATCH('/databases/clusters/{database}', {
    params: { path: { database: id } },
    body: { config: asClusterConfig(config) },
  })

  return resolveDatabaseCluster({ client, ui, interactive }, id, { announce: false })
}
