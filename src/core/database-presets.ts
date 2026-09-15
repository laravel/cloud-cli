/**
 * The canned cluster configurations — Dev, Prod, Scale — offered before anyone is asked to fill
 * in a config field by hand.
 *
 * The values are Cloud's recommendations, not the API's: nothing serves them, so they live here.
 */

export type PresetConfig = Record<string, string | number | boolean>

type Preset = { name: string; config: PresetConfig }

const MYSQL_PRESETS: Preset[] = [
  {
    name: 'Dev',
    config: {
      size: 'db-flex.m-1vcpu-512mb',
      storage: 5,
      retention_days: 1,
      uses_scheduled_snapshots: false,
      is_public: false,
    },
  },
  {
    name: 'Prod',
    config: {
      size: 'db-flex.m-1vcpu-2gb',
      storage: 20,
      retention_days: 7,
      uses_scheduled_snapshots: false,
      is_public: false,
    },
  },
  {
    name: 'Scale',
    config: {
      size: 'db-pro.m-4vcpu-16gb',
      storage: 200,
      retention_days: 14,
      uses_scheduled_snapshots: false,
      is_public: false,
    },
  },
]

const NEON_PRESETS: Preset[] = [
  { name: 'Dev', config: { cu_min: 0.25, cu_max: 0.25, suspend_seconds: 300, retention_days: 0 } },
  { name: 'Prod', config: { cu_min: 0.25, cu_max: 1, suspend_seconds: 0, retention_days: 7 } },
  { name: 'Scale', config: { cu_min: 1, cu_max: 4, suspend_seconds: 0, retention_days: 14 } },
]

/**
 * Keyed on the type names the API accepts today. They used to bake the version in —
 * `laravel_mysql_8`, `neon_serverless_postgres_18` — and the version is now a field of its own,
 * so `neon_serverless_postgres_17` and `_18` collapse into one entry. Those retired names are
 * still accepted on create for compatibility, but they are not what `/databases/types` offers.
 */
const PRESETS: Record<string, Preset[]> = {
  laravel_mysql: MYSQL_PRESETS,
  neon_serverless_postgres: NEON_PRESETS,
}

/** Only these types have presets, and only these types may be created from the CLI at all. */
export const hasPresets = (type: string): boolean => type in PRESETS

export const presetsFor = (type: string): Preset[] => PRESETS[type] ?? []

export const presetNamed = (type: string, name: string): PresetConfig | undefined =>
  presetsFor(type).find((preset) => preset.name === name)?.config

/** The line under the picker, so the difference between Dev and Prod is visible before choosing. */
export function describePreset(type: string, config: PresetConfig): string {
  if (type === 'laravel_mysql') {
    const days = Number(config.retention_days)

    return `${instanceSize(String(config.size))} · ${config.storage}GB storage · ${days} ${days === 1 ? 'day' : 'days'} backups`
  }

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

const SIZE_PATTERN = /^db-(pro|flex)\.[mcg]-(\d+)vcpu-(\d+)(gb|mb)$/

/** `db-flex.m-1vcpu-512mb` reads as `Flex (1 vCPU · 512 MiB RAM)`. */
function instanceSize(size: string): string {
  const match = SIZE_PATTERN.exec(size)

  if (match === null) {
    return size
  }

  const [, tier = '', cpus = '', memory = '', unit = ''] = match

  return `${tier.charAt(0).toUpperCase()}${tier.slice(1)} (${cpus} vCPU · ${memory} ${unit === 'gb' ? 'GiB' : 'MiB'} RAM)`
}

const computeUnits = (value: unknown): string => {
  const units = String(value)

  return units === '0.25' ? '¼' : units === '0.5' ? '½' : units
}
