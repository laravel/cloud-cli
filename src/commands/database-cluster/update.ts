import { Args, Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import { asClusterConfig } from '../../api/requests.js'
import { CloudCommand } from '../../core/cloud-command.js'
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

  static override examples = [
    '<%= config.bin %> database-cluster:update',
    '<%= config.bin %> database-cluster:update my-cluster --storage=50',
  ]

  static override flags = {
    size: Flags.string({ description: 'Instance size' }),
    storage: Flags.string({ description: 'Storage in GB' }),
    'retention-days': Flags.string({ description: 'Days to retain backups' }),
    'is-public': Flags.string({ description: 'Whether publicly accessible' }),
    'uses-scheduled-snapshots': Flags.string({
      description: 'Whether scheduled backups are enabled',
    }),
    'cu-min': Flags.string({ description: 'Minimum compute units (Neon)' }),
    'cu-max': Flags.string({ description: 'Maximum compute units (Neon)' }),
    'suspend-seconds': Flags.string({ description: 'Seconds before scale to zero (Neon)' }),
    'uses-pitr': Flags.string({ description: 'Whether point-in-time recovery is enabled' }),
    'maintenance-window': Flags.string({ description: 'UTC maintenance window' }),
    'deployment-option': Flags.string({ description: 'single-az or multi-az' }),
    force: Flags.boolean({ description: 'Force update without confirmation' }),
  }

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DatabaseClusterUpdate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Updating Database Cluster')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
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

    ui.success(`Database cluster updated: ${updated.name}`)
    ui.outro()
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
