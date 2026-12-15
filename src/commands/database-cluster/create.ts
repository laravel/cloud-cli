import { Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { RequestBody } from '../../api/requests.js'
import { asClusterConfig, oneOf } from '../../api/requests.js'
import { fetchRegions } from '../../core/regions.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { booleanFlag, cli } from '@laravel/baton/oclif'
import { askConfigField, CONFIG_FLAGS, configFlag, createKind } from '../../core/database-config.js'
import type { Preset } from '../../core/database-presets.js'
import { describePreset, fetchPresets, pickPreset } from '../../core/database-presets.js'
import type { ResolverContext } from '../../core/resolvers.js'
import type { DatabaseConfigField, DatabaseType } from '../../core/database-types.js'
import {
  coerceConfigValue,
  configFieldLabel,
  byVersion,
  fetchDatabaseTypes,
} from '../../core/database-types.js'
import { CloudError } from '../../core/errors.js'
import type { Form } from '@laravel/baton/core'
import type { Ui } from '../../ui/headless.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'
import type { DatabaseCluster } from '../../models/types.js'
import { cloud } from '../../core/laravel-cli.js'

/** Lowercase, digits, hyphens and underscores — what the API will accept as a cluster name. */
const NAME_PATTERN = /^[a-z0-9_-]+$/

/** The way out of the canned configurations and into the schema's own fields. */
const CUSTOM = 'custom'

export default class DatabaseClusterCreate extends CloudCommand {
  static override description = 'Create a new database cluster'

  static override aliases = ['db-cluster:create']

  static override examples = cli(
    'database-cluster:create',
    'database-cluster:create --name=main --type=laravel_mysql --db-version=8.4',
  )

  static override flags = {
    name: Flags.string({ description: 'Database cluster name' }),
    type: Flags.string({ description: `Database type (see ${cloud()} database-cluster:types)` }),
    // Not `--version`: that is the CLI's own, and a command may not shadow it.
    'db-version': Flags.string({
      description: `Database engine version (see ${cloud()} database-cluster:types)`,
    }),
    region: Flags.string({ description: `Database region (see ${cloud()} region:list)` }),
    preset: Flags.string({
      description:
        'Preset to start from, as listed for the type and region (e.g. dev, prod; any case). Defaults to the first offered',
    }),
    cluster: Flags.string({
      description: 'Dedicated cluster ID to create the database cluster on',
    }),
    'create-default-database': booleanFlag({
      description: 'Create a default database (Neon clusters always do). Defaults to true',
    }),
    ...CONFIG_FLAGS,
  }

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { flags } = await this.parse(DatabaseClusterCreate)
    const { ui, client, context } = await this.begin('Create Database Cluster', flags)
    const form = this.form(ui, { flags })

    const cluster = await form.submit(async () => {
      const name = await form.field<string>('name', {
        prompt: (current) =>
          ui.text({
            label: 'Name',
            defaultValue: current ?? '',
            required: true,
            validate: (value) => {
              if (!NAME_PATTERN.test(value)) {
                return 'Must contain only lowercase letters, numbers, hyphens and underscores'
              }

              if (value.length < 2) {
                return 'Must be at least 2 characters'
              }

              return value.length > 40 ? 'Must be less than 40 characters' : undefined
            },
          }),
      })

      // A retired type keeps its entry with no versions, and can no longer be created.
      const types = (
        await ui.spin('Fetching database types...', () => fetchDatabaseTypes(context))
      ).filter((type) => type.versions.length > 0)

      const typeName = await form.field<string>('type', {
        prompt: (current) =>
          ui.select({
            label: 'Database type',
            options: types.map((type) => ({ value: type.type, label: type.label })),
            defaultValue: current ?? '',
          }),
      })

      const type = types.find((candidate) => candidate.type === typeName)

      const clusterType = oneOf(
        types.map((candidate) => candidate.type),
        typeName,
      ) as CreateBody['type'] | undefined

      if (clusterType === undefined) {
        throw new CloudError(
          `Unknown database type [${typeName}]. Use one of: ${types.map((candidate) => candidate.type).join(', ')} (pass the version with --db-version).`,
        )
      }

      // The engine version used to be baked into the type name and is now a field of its own.
      // `/databases/types` lists only the creatable ones; `byVersion` decides which is newest
      // rather than trusting the order they arrived in. One version is not a choice, so it is
      // taken rather than asked about.
      const offered = [...(type?.versions ?? [])].sort(byVersion)
      const newest = offered.at(-1) ?? ''

      if (offered.length === 0) {
        throw new CloudError(`No version of ${type?.label ?? typeName} can be created right now.`)
      }

      const version = await form.field<string>('version', {
        flag: 'db-version',
        prompt: async (current) =>
          offered.length === 1
            ? newest
            : ui.select({
                label: 'Version',
                options: [...offered].reverse().map((value) => ({ value, label: value })),
                defaultValue: current ?? newest,
              }),
        fallback: () => newest,
      })

      const regions = await ui.spin('Fetching regions...', () => fetchRegions(context))
      const available = regions.filter((region) => type?.regions.includes(region.value) ?? true)

      const region = await form.field<string>('region', {
        prompt: (current) =>
          ui.select({
            label: 'Region',
            options: available,
            defaultValue: current ?? available[0]?.value ?? '',
          }),
      })

      const clusterRegion = oneOf(
        available.map((candidate) => candidate.value),
        region,
      )

      if (clusterRegion === undefined) {
        throw new CloudError(
          `Unknown region [${region}]. Use one of: ${available.map((candidate) => candidate.value).join(', ')}.`,
        )
      }

      const config = await this.resolveConfig(context, form, {
        type,
        typeName: clusterType,
        region: clusterRegion,
        preset: flags.preset,
        passed: passedConfigFlags(flags),
      })

      const cluster = form.declare('cluster_id', { flag: 'cluster' })
      const createDefault = form.declare('create_default_database')

      return ui.spin('Creating database cluster...', () =>
        createCluster(client, {
          type: clusterType,
          version,
          name,
          region: clusterRegion,
          config: asClusterConfig(config),
          ...(cluster === undefined ? {} : { cluster_id: cluster }),
          ...(createDefault === undefined
            ? {}
            : { create_default_database: createDefault === 'true' }),
        }),
      )
    })

    this.respond(cluster)

    ui.success(`Database cluster \`${cluster.name}\` created.`)
  }

  /** Asked once and remembered, so a rejected name does not mean choosing a preset again. */
  private preset: string | undefined

  /**
   * A preset's settings with any config flags written over them, or the schema's fields one by
   * one for a custom configuration.
   *
   * A headless run takes the preset `--preset` names, or the first offered. With no presets at
   * all, it falls through to the schema's fields, which the flags then have to fill.
   */
  private async resolveConfig(
    context: ResolverContext,
    form: Form,
    choice: {
      type: DatabaseType | undefined
      typeName: CreateBody['type']
      region: CreateBody['region']
      preset: string | undefined
      passed: Record<string, unknown>
    },
  ): Promise<Record<string, unknown>> {
    const { ui } = context
    const { type, typeName, region, passed } = choice
    const schema = type?.configSchema ?? []

    refuseForeignFlags(passed, schema, type?.label ?? typeName)

    const presets = await ui.spin('Fetching database presets...', () =>
      fetchPresets(context, typeName, region),
    )

    const canned = await this.choosePreset(ui, presets, choice)

    const config: Record<string, unknown> = canned === undefined ? {} : { ...canned.config }

    for (const field of schema) {
      const flag = configFlag(field)

      // On a preset only what a flag named is touched; a rejection still asks for it again.
      if (canned !== undefined && passed[flag] === undefined) {
        continue
      }

      const kind = createKind(field)

      const value = await form.field<string>(`config.${field.name}`, {
        flag,
        prompt: (current) =>
          askConfigField(ui, field, {
            kind,
            label: configFieldLabel(field.name),
            defaultValue:
              current ?? field.example ?? field.choices[0] ?? (kind === 'number' ? '0' : ''),
            required: field.required,
          }),
        ...(field.required ? {} : { fallback: () => '' }),
      })

      if (value !== '') {
        config[field.name] = coerceConfigValue(field, value)
      }
    }

    return config
  }

  /** `undefined` for a custom configuration. */
  private async choosePreset(
    ui: Ui,
    presets: readonly Preset[],
    choice: { typeName: string; region: string; preset: string | undefined },
  ): Promise<Preset | undefined> {
    const { typeName, region, preset } = choice

    if (preset !== undefined || (!this.isInteractive && presets.length > 0)) {
      return pickPreset(presets, preset, { type: typeName, region, flag: 'preset' })
    }

    if (!this.isInteractive) {
      return undefined
    }

    // A choice made before a rejection may not exist in the region picked on the retry.
    if (this.preset !== CUSTOM && !presets.some((candidate) => candidate.key === this.preset)) {
      this.preset = await ui.select({
        label: 'Configuration',
        options: [
          ...presets.map((candidate) => ({ value: candidate.key, label: candidate.label })),
          { value: CUSTOM, label: 'Custom' },
        ],
        defaultValue: presets[0]?.key ?? CUSTOM,
        info: (option) => {
          const offered = presets.find((candidate) => candidate.key === option?.value)

          return offered === undefined
            ? 'Custom configuration'
            : describePreset(typeName, offered.config)
        },
      })
    }

    return presets.find((candidate) => candidate.key === this.preset)
  }
}

const passedConfigFlags = (flags: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.keys(CONFIG_FLAGS).flatMap((flag) =>
      flags[flag] === undefined ? [] : [[flag, flags[flag]]],
    ),
  )

/** Said before anything is sent, since the API would otherwise drop a setting the type lacks. */
function refuseForeignFlags(
  passed: Record<string, unknown>,
  schema: readonly DatabaseConfigField[],
  label: string,
): void {
  const known = new Set(schema.map(configFlag))
  const foreign = Object.keys(passed).find((flag) => !known.has(flag))

  if (foreign !== undefined) {
    throw new CloudError(`The --${foreign} option does not apply to ${label} clusters.`, {
      code: 'invalid_usage',
    })
  }
}

type CreateBody = RequestBody<'/databases/clusters', 'post'>

async function createCluster(client: CloudClient, body: CreateBody): Promise<DatabaseCluster> {
  const { data } = await client.POST('/databases/clusters', { body })

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return the created database cluster.')
  }

  return DatabaseClusterModel.fromResource(data.data, data.included)
}
