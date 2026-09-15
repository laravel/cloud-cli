import { describe, expect, it } from 'vite-plus/test'
import { presetProblems, presetsFor } from '../../src/core/database-presets.js'
import { byVersion, toConfigField } from '../../src/core/database-types.js'
import type { DatabaseConfigField } from '../../src/core/database-types.js'
import schemas from './database-schemas.json' with { type: 'json' }

/**
 * Two guards against the same thing: something hard-coded here drifting from something the API
 * already says. Neither fails loudly on its own, which is why they are pinned.
 *
 * `database-schemas.json` is generated, never written by hand —
 * `test/unit/generate-database-schemas.php` dumps what `/databases/types` serves as
 * `config_schema`. The first version of this test transcribed those bounds instead and passed
 * while every MySQL preset named a size the API had retired.
 */

/** The real mapping, not a copy of it — that is what let this pass while production failed. */
const fieldsOf = (type: keyof typeof schemas): DatabaseConfigField[] =>
  (schemas[type] as Parameters<typeof toConfigField>[0][]).map(toConfigField)

describe('database presets', () => {
  it('satisfies the schema the API serves', () => {
    for (const type of ['laravel_mysql', 'neon_serverless_postgres'] as const) {
      const presets = presetsFor(type)

      expect(presets.length, `${type} has no presets`).toBeGreaterThan(0)

      for (const preset of presets) {
        expect(presetProblems(preset.config, fieldsOf(type)), `${type} ${preset.name}`).toEqual([])
      }
    }
  })

  it('names what a drifted preset gets wrong', () => {
    const neon = fieldsOf('neon_serverless_postgres')

    expect(presetProblems({ cu_min: 3, retention_days: 9999 }, neon)).toEqual([
      'cu_max is required and the preset does not set it',
      'suspend_seconds is required and the preset does not set it',
      'cu_min must be one of: 0.25, 0.5, 1, 2, 4, 8, 10',
      'retention_days must be at most 30',
    ])

    expect(presetProblems({ nonsense: 1 }, fieldsOf('laravel_mysql'))).toContain(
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
