import type { Ui } from '../ui/headless.js'
import type { DatabaseConfigField } from './database-types.js'

/**
 * A cluster's settings are described by the API rather than known in advance, so both
 * `database-cluster:create` and `:update` build their prompts from `config_schema`.
 *
 * Everything is carried as a string — which is what a flag gives us anyway — and turned back into
 * the type the schema declares by `coerceConfigValue` on the way out.
 */

export type ConfigFieldKind = 'select' | 'boolean' | 'number' | 'text'

/**
 * Create and update disagree about `number`, and the PHP is the reason: `CreatesDatabaseCluster`
 * has no branch for it, so a Neon compute unit is typed into a plain text field there and stepped
 * with a number prompt under `database-cluster:update`.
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
      defaultValue: defaultValue === 'true' || defaultValue === '1',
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
