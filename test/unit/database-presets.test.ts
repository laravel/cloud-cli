import { describe, expect, it } from 'vite-plus/test'
import { presetProblems, presetsFor } from '../../src/core/database-presets.js'
import { byVersion } from '../../src/core/database-types.js'
import type { DatabaseConfigField } from '../../src/core/database-types.js'

/**
 * Two guards against the same thing: something hard-coded here drifting from something the API
 * already says. Neither fails loudly on its own, which is why they are pinned.
 *
 * The schemas below are transcribed from `~/Herd/cloud`'s `NeonServerlessConfig` and
 * `LaravelMysqlConfig` — the classes `/databases/types` serves `config_schema` from.
 */

const field = (name: string, extra: Partial<DatabaseConfigField> = {}): DatabaseConfigField => ({
  name,
  type: 'string',
  required: true,
  choices: [],
  ...extra,
})

const NEON_SCHEMA: DatabaseConfigField[] = [
  field('cu_min', { type: 'number', choices: ['0.25', '0.5', '1', '2', '4', '8', '10'] }),
  field('cu_max', { type: 'number', choices: ['0.25', '0.5', '1', '2', '4', '8', '10'] }),
  field('suspend_seconds', { type: 'integer', min: 0, max: 604_800 }),
  field('retention_days', { type: 'integer', min: 0, max: 30 }),
]

const MYSQL_SCHEMA: DatabaseConfigField[] = [
  field('size', {
    choices: ['db-flex.m-1vcpu-512mb', 'db-flex.m-1vcpu-2gb', 'db-pro.m-4vcpu-16gb'],
  }),
  field('storage', { type: 'integer', min: 5, max: 1000 }),
  field('is_public', { type: 'boolean' }),
  field('uses_scheduled_snapshots', { type: 'boolean' }),
  field('retention_days', { type: 'integer', min: 0, max: 30 }),
]

describe('database presets', () => {
  it('satisfies the schema the API describes', () => {
    for (const [type, schema] of [
      ['neon_serverless_postgres', NEON_SCHEMA],
      ['laravel_mysql', MYSQL_SCHEMA],
    ] as const) {
      const presets = presetsFor(type)

      expect(presets.length, `${type} has no presets`).toBeGreaterThan(0)

      for (const preset of presets) {
        expect(presetProblems(preset.config, schema), `${type} ${preset.name}`).toEqual([])
      }
    }
  })

  it('names what a drifted preset gets wrong', () => {
    expect(presetProblems({ cu_min: 3, retention_days: 99 }, NEON_SCHEMA)).toEqual([
      'cu_max is required and the preset does not set it',
      'suspend_seconds is required and the preset does not set it',
      'cu_min must be one of: 0.25, 0.5, 1, 2, 4, 8, 10',
      'retention_days must be at most 30',
    ])

    expect(presetProblems({ nonsense: 1 }, MYSQL_SCHEMA)).toContain(
      'nonsense is not a field of this database type',
    )
  })

  /** Nothing in the API or the spec promises an order, so "newest" cannot rely on one. */
  it('orders versions by number, not by arrival', () => {
    expect(['18', '16', '17'].sort(byVersion).at(-1)).toBe('18')
    expect(['8.4', '8.0'].sort(byVersion).at(-1)).toBe('8.4')
    expect(['9', '10', '8.4'].sort(byVersion).at(-1)).toBe('10')
  })
})
