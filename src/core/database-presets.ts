/**
 * The canned cluster configurations — Dev, Prod, Scale — offered before anyone is asked to fill
 * in a config field by hand. `/databases/presets` serves them per type and region, since sizes
 * differ by region and a plan can leave a preset out.
 */

import type { components } from '../api/schema.js'
import type { Region } from '../api/requests.js'
import { CloudError } from './errors.js'
import type { ResolverContext } from './resolvers.js'

export type PresetConfig = Record<string, unknown>

export type Preset = { key: string; label: string; config: PresetConfig }

export async function fetchPresets(
  context: ResolverContext,
  type: components['schemas']['DatabaseType'],
  region: Region,
): Promise<Preset[]> {
  const { data } = await context.client.GET('/databases/presets', {
    params: { query: { type, region } },
  })

  return (data?.data ?? []).map((preset) => ({
    key: preset.key,
    label: preset.label,
    config: { ...preset.config },
  }))
}

/**
 * The preset a flag names, any case. With nothing named it is `dev`, or the first offered: a plan
 * or region can leave `dev` out, and only an explicit choice must match.
 */
export function pickPreset(
  presets: readonly Preset[],
  named: string | undefined,
  where: { type: string; region: string; flag?: string },
): Preset {
  const wanted = (named ?? 'dev').toLowerCase()
  const preset = presets.find((candidate) => candidate.key.toLowerCase() === wanted)

  if (preset !== undefined) {
    return preset
  }

  const [first] = presets

  if (first === undefined) {
    throw new CloudError(
      `No presets are available for database type "${where.type}" in region "${where.region}".`,
    )
  }

  if (named === undefined) {
    return first
  }

  throw new CloudError(
    `Unknown --${where.flag ?? 'database-preset'} value "${named}" for database type "${where.type}" in region "${where.region}". Use one of: ${presets.map((candidate) => candidate.key).join(', ')}.`,
  )
}

/** The line under the picker, so the difference between Dev and Prod is visible before choosing. */
export function describePreset(type: string, config: PresetConfig): string {
  if (type === 'neon_serverless_postgres') {
    return describeNeon(config)
  }

  if (type !== 'laravel_mysql') {
    return describeAny(config)
  }

  const days = Number(config.retention_days)

  return `${instanceSize(String(config.size))} · ${String(config.storage)} GiB storage · ${days} ${days === 1 ? 'day' : 'days'} backups`
}

function describeNeon(config: PresetConfig): string {
  const min = computeUnits(config.cu_min)
  const max = computeUnits(config.cu_max)
  const suspend = Number(config.suspend_seconds)
  const retention = Number(config.retention_days)

  return [
    `${min === max ? min : `${min} – ${max}`} vCPU units`,
    suspend > 0 ? `Scale to zero after ${suspend} seconds` : 'No scale to zero',
    retention === 0 ? 'No backups' : `${retention} days PITR`,
  ].join(' · ')
}

/** A type with no summary of its own: its scalar settings, as `size: db.t4g.micro · storage: 20`. */
const describeAny = (config: PresetConfig): string =>
  Object.entries(config)
    .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
    .map(([key, value]) => `${key.replaceAll('_', ' ')}: ${String(value)}`)
    .join(' · ')

const SIZE_PATTERN = /^mysql-(pro|flex)-(\d+)(gb|mb)$/

/**
 * `mysql-flex-512mb` reads as `Flex (512 MiB RAM)`.
 *
 * The retired names carried a vCPU count — `db-flex.m-1vcpu-512mb` — and the current ones do not,
 * so neither does this. Anything that does not parse is shown as it came.
 */
function instanceSize(size: string): string {
  const match = SIZE_PATTERN.exec(size)

  if (match === null) {
    return size
  }

  const [, tier = '', memory = '', unit = ''] = match

  return `${tier.charAt(0).toUpperCase()}${tier.slice(1)} (${memory} ${unit === 'gb' ? 'GiB' : 'MiB'} RAM)`
}

const computeUnits = (value: unknown): string => {
  const units = String(value)

  return units === '0.25' ? '¼' : units === '0.5' ? '½' : units
}
