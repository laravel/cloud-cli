import { describe, expect, it } from 'vite-plus/test'
import { pickPreset, type Preset } from '../../src/core/database-presets.js'
import { byVersion, toConfigField } from '../../src/core/database-types.js'
import schemas from './database-schemas.json' with { type: 'json' }

/** Recorded from `/databases/presets?type=neon_serverless_postgres&region=us-east-2`. */
const PRESETS: Preset[] = [
  {
    key: 'dev',
    label: 'Dev',
    config: { cu_min: 0.25, cu_max: 0.25, suspend_seconds: 300, retention_days: 1 },
  },
  {
    key: 'prod',
    label: 'Prod',
    config: { cu_min: 0.25, cu_max: 1, suspend_seconds: 0, retention_days: 7 },
  },
  {
    key: 'scale',
    label: 'Scale',
    config: { cu_min: 1, cu_max: 4, suspend_seconds: 0, retention_days: 14 },
  },
]

const WHERE = { type: 'neon_serverless_postgres', region: 'us-east-2' }

describe('database presets', () => {
  it('matches a named preset in any case', () => {
    expect(pickPreset(PRESETS, 'PROD', WHERE).key).toBe('prod')
  })

  it('takes dev when nothing is named, and the first offered when dev is not', () => {
    expect(pickPreset(PRESETS, undefined, WHERE).key).toBe('dev')
    expect(pickPreset(PRESETS.slice(1), undefined, WHERE).key).toBe('prod')
  })

  it('refuses a named preset that is not offered, naming the ones that are', () => {
    expect(() => pickPreset(PRESETS.slice(1), 'dev', WHERE)).toThrow('Use one of: prod, scale.')
  })

  it('refuses when the region offers none', () => {
    expect(() => pickPreset([], undefined, WHERE)).toThrow('No presets are available')
  })

  /** `config_schema[].enum` is typed as strings and arrives as numbers. The real mapping, not a copy. */
  it('reads a numeric enum as strings', () => {
    const field = schemas.neon_serverless_postgres.find((candidate) => candidate.name === 'cu_min')

    expect(toConfigField(field as Parameters<typeof toConfigField>[0]).choices).toContain('0.25')
  })

  /** Nothing in the API or the spec promises an order, so "newest" cannot rely on one. */
  it('orders versions by number, not by arrival', () => {
    expect(['18', '16', '17'].sort(byVersion).at(-1)).toBe('18')
    expect(['8.4', '8.0'].sort(byVersion).at(-1)).toBe('8.4')
    expect(['9', '10', '8.4'].sort(byVersion).at(-1)).toBe('10')
  })
})
