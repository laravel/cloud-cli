import type { Ui } from '../ui/headless.js'
import type { DatabaseConfigField } from './database-types.js'
import { Flags } from '@oclif/core'
import { booleanFlag, isTrue } from '@laravel/baton/oclif'
import { databaseDeploymentOptionValues } from '../api/schema.js'

/**
 * A cluster's settings are described by the API rather than known in advance, so both
 * `database-cluster:create` and `:update` build their prompts from `config_schema`.
 *
 * Everything is carried as a string — which is what a flag gives us anyway — and turned back into
 * the type the schema declares by `coerceConfigValue` on the way out.
 */

/**
 * A flag per setting the engines have today, named after the schema field with dashes. Which of
 * them a cluster takes is still `config_schema`'s call.
 */
export const CONFIG_FLAGS = {
  size: Flags.string({ description: 'Instance size (Laravel MySQL, AWS RDS)' }),
  storage: Flags.string({ description: 'Storage in GiB (Laravel MySQL, AWS RDS)' }),
  'storage-autoscale-max-gb': Flags.string({
    description:
      'Largest storage in GiB the cluster may grow to on its own, or "null" to turn it off (Laravel MySQL)',
  }),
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
  'suspend-seconds': Flags.string({
    description: 'Seconds of inactivity before scale to zero, 0 for never (Laravel MySQL, Neon)',
  }),
  'uses-pitr': booleanFlag({
    description:
      'Keep point-in-time recovery, to restore to any moment in the retention period (AWS RDS)',
  }),
  'maintenance-window': Flags.string({
    description:
      'When automated maintenance may run, in UTC, 30 or 60 minutes long, e.g. sun:06:00-sun:06:30',
  }),
  'deployment-option': Flags.string({
    description: `Deployment option (${databaseDeploymentOptionValues.join(', ')}) (AWS RDS)`,
  }),
  'read-replicas': Flags.string({ description: 'Number of read replicas (AWS RDS)' }),
}

export const configFlag = (field: DatabaseConfigField): string => field.name.replaceAll('_', '-')

export type ConfigFieldKind = 'select' | 'boolean' | 'number' | 'text'

/**
 * Create and update disagree about `number`: a Neon compute unit is typed into a plain text field
 * on create and stepped with a number prompt on update.
 */
export const createKind = (field: DatabaseConfigField): ConfigFieldKind =>
  field.choices.length > 0
    ? 'select'
    : field.type === 'boolean'
      ? 'boolean'
      : field.type === 'integer'
        ? 'number'
        : 'text'

export const updateKind = (field: DatabaseConfigField): ConfigFieldKind =>
  field.choices.length > 0
    ? 'select'
    : field.type === 'boolean'
      ? 'boolean'
      : field.type === 'integer' || field.type === 'number'
        ? 'number'
        : 'text'

export async function askConfigField(
  ui: Ui,
  field: DatabaseConfigField,
  options: { kind: ConfigFieldKind; label: string; defaultValue: string; required: boolean },
): Promise<string> {
  const { kind, label, defaultValue, required } = options
  const hint = field.description ?? ''

  if (kind === 'select') {
    return ui.select({
      label,
      options: field.choices.map((choice) => ({ value: choice, label: choice })),
      defaultValue,
    })
  }

  if (kind === 'boolean') {
    const answer = await ui.confirm({
      label,
      defaultValue: isTrue(defaultValue),
      hint,
    })

    return String(answer)
  }

  if (kind === 'number') {
    const answer = await ui.number({
      label,
      hint,
      required,
      ...(defaultValue === '' ? {} : { defaultValue: Number(defaultValue) }),
      ...(field.min === undefined ? {} : { min: field.min }),
      ...(field.max === undefined ? {} : { max: field.max }),
    })

    return answer === null ? '' : String(answer)
  }

  return ui.text({ label, defaultValue, required, hint })
}
