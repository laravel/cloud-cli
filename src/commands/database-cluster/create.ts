import { Flags } from '@oclif/core'
import type { CloudClient } from '../../api/client.js'
import type { RequestBody } from '../../api/requests.js'
import { asClusterConfig, oneOf } from '../../api/requests.js'
import { fetchRegions } from '../../core/regions.js'
import { CloudCommand } from '../../core/cloud-command.js'
import { askConfigField, createKind } from '../../core/database-config.js'
import {
  describePreset,
  hasPresets,
  presetNamed,
  presetProblems,
  presetsFor,
} from '../../core/database-presets.js'
import type { DatabaseType } from '../../core/database-types.js'
import {
  coerceConfigValue,
  configFieldLabel,
  byVersion,
  fetchDatabaseTypes,
} from '../../core/database-types.js'
import { CloudError } from '../../core/errors.js'
import type { Form } from '../../core/form.js'
import { DatabaseClusterModel } from '../../models/database-cluster.js'
import type { DatabaseCluster } from '../../models/types.js'
import type { Ui } from '../../ui/headless.js'

/** Lowercase, digits, hyphens and underscores — what the API will accept as a cluster name. */
const NAME_PATTERN = /^[a-z0-9_-]+$/

/** The way out of the canned configurations and into the schema's own fields. */
const CUSTOM = 'Custom'

export default class DatabaseClusterCreate extends CloudCommand {
  static override description = 'Create a new database cluster'

  static override aliases = ['db-cluster:create']

  static override examples = [
    '<%= config.bin %> database-cluster:create',
    '<%= config.bin %> database-cluster:create --name=main --type=laravel_mysql --db-version=8.4',
  ]

  static override flags = {
    name: Flags.string({ description: 'Database cluster name' }),
    type: Flags.string({ description: 'Database type' }),
    // Not `--version`: that is the CLI's own, and a command may not shadow it.
    'db-version': Flags.string({ description: 'Database engine version' }),
    region: Flags.string({ description: 'Database region' }),
  }

  static override jsonModel = DatabaseClusterModel

  async run(): Promise<void> {
    const { flags } = await this.parse(DatabaseClusterCreate)

    this.parsedFlags = flags

    const ui = await this.ui()

    ui.intro('Create Database Cluster')

    const client = await this.client(ui)

    const context = { client, ui, interactive: this.isInteractive }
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

              if (value.length < 3) {
                return 'Must be at least 3 characters'
              }

              return value.length > 40 ? 'Must be less than 40 characters' : undefined
            },
          }),
      })

      // Only the types that have presets can be created from here.
      const types = (
        await ui.spin('Fetching database types...', () => fetchDatabaseTypes(context))
      ).filter((type) => hasPresets(type.type))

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
        this.failAndExit(
          `Unknown database type [${typeName}]. Use one of: ${types.map((candidate) => candidate.type).join(', ')}.`,
        )
      }

      // The engine version used to be baked into the type name and is now a field of its own.
      // `/databases/types` lists only the creatable ones; `byVersion` decides which is newest
      // rather than trusting the order they arrived in. One version is not a choice, so it is
      // taken rather than asked about.
      const offered = [...(type?.versions ?? [])].sort(byVersion)
      const newest = offered.at(-1) ?? ''

      if (offered.length === 0) {
        this.failAndExit(`No version of ${type?.label ?? typeName} can be created right now.`)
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
        this.failAndExit(
          `Unknown region [${region}]. Use one of: ${available.map((candidate) => candidate.value).join(', ')}.`,
        )
      }

      const config = await this.resolveConfig(ui, form, typeName, type)

      return ui.spin('Creating database cluster...', () =>
        createCluster(client, {
          type: clusterType,
          version,
          name,
          region: clusterRegion,
          config: asClusterConfig(config),
        }),
      )
    })

    this.emitJsonAndExit(cluster)

    ui.success(`Database cluster \`${cluster.name}\` created.`)
  }

  /** Asked once and remembered, so a rejected name does not mean choosing a preset again. */
  private preset: string | undefined

  private async resolveConfig(
    ui: Ui,
    form: Form,
    typeName: string,
    type: DatabaseType | undefined,
  ): Promise<Record<string, unknown>> {
    const presets = presetsFor(typeName)

    this.preset ??= await ui.select({
      label: 'Configuration',
      options: [...presets.map((preset) => preset.name), CUSTOM].map((name) => ({
        value: name,
        label: name,
      })),
      defaultValue: presets[0]?.name ?? CUSTOM,
      info: (option) => {
        if (option === undefined) {
          return undefined
        }

        const config = presetNamed(typeName, option.value)

        return config === undefined
          ? `${option.value} configuration`
          : describePreset(typeName, config)
      },
    })

    const canned = presetNamed(typeName, this.preset)

    if (canned !== undefined) {
      // A preset skips the prompts, so the schema is the only thing that would have checked it.
      const problems = presetProblems(canned, type?.configSchema ?? [])

      if (problems.length > 0) {
        this.failAndExit(
          `The ${this.preset} preset no longer matches what ${typeName} accepts: ${problems.join('; ')}. This is a bug in the CLI — use Custom for now.`,
        )
      }

      return canned
    }

    const config: Record<string, unknown> = {}

    for (const field of type?.configSchema ?? []) {
      const kind = createKind(field)

      const value = await form.field<string>(`config.${field.name}`, {
        prompt: (current) =>
          askConfigField(ui, field, {
            kind,
            label: configFieldLabel(field.name),
            defaultValue:
              current ?? field.example ?? field.choices[0] ?? (kind === 'number' ? '0' : ''),
            required: field.required,
          }),
      })

      config[field.name] = coerceConfigValue(field, value)
    }

    return config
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
