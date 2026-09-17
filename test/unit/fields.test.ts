import { describe, expect, it } from 'vite-plus/test'
import type { JsonValue } from '../../src/core/fields.js'
import {
  dot,
  filterByFields,
  matchesRequestedField,
  parseFieldList,
  undot,
} from '../../src/core/fields.js'
import contractCases from './fields-contract.json' with { type: 'json' }

type ContractCase = { name: string; data: JsonValue; fields: string; expected: JsonValue }

/**
 * `fields-contract.json` is a recorded table of what `--fields` has answered since before this
 * codebase existed, not a set of expectations anyone wrote down from the rules. Agents and scripts
 * pass paths against that behavior, so a case here changing is a broken consumer somewhere.
 *
 * Do not edit it to make a test pass.
 */
describe('--fields answers what it has always answered', () => {
  it.each(contractCases as ContractCase[])('$name', ({ data, fields, expected }) => {
    expect(filterByFields(data, fields)).toEqual(expected)
  })

  it('covers every recorded case', () => {
    expect((contractCases as ContractCase[]).length).toBeGreaterThanOrEqual(22)
  })
})

describe('dot', () => {
  it('flattens nested objects to leaf paths', () => {
    expect(dot({ a: { b: 1, c: { d: 2 } } })).toEqual({ 'a.b': 1, 'a.c.d': 2 })
  })

  it('indexes array elements', () => {
    expect(dot({ a: ['x', 'y'] })).toEqual({ 'a.0': 'x', 'a.1': 'y' })
  })

  it('treats empty arrays and objects as leaves so the key survives', () => {
    expect(dot({ a: [], b: {} })).toEqual({ a: [], b: {} })
  })

  it('treats null as a leaf', () => {
    expect(dot({ a: null })).toEqual({ a: null })
  })
})

describe('undot', () => {
  it('rebuilds nested objects', () => {
    expect(undot({ 'a.b': 1, 'a.c': 2 })).toEqual({ a: { b: 1, c: 2 } })
  })

  it('rebuilds arrays when keys are exactly 0..n-1', () => {
    expect(undot({ 'a.0': 'x', 'a.1': 'y' })).toEqual({ a: ['x', 'y'] })
  })

  it('keeps non-sequential numeric keys as an object, matching json_encode', () => {
    expect(undot({ 'a.1': 'x', 'a.2': 'y' })).toEqual({ a: { 1: 'x', 2: 'y' } })
  })

  it('round-trips through dot', () => {
    const original = { id: 'a', envs: [{ name: 'prod', tags: ['x'] }], meta: null }

    expect(undot(dot(original))).toEqual(original)
  })
})

describe('matchesRequestedField', () => {
  it('matches an exact path', () => {
    expect(matchesRequestedField('name', ['name'])).toBe(true)
  })

  it('matches descendants of a requested path', () => {
    expect(matchesRequestedField('organization.slug', ['organization'])).toBe(true)
  })

  it('does not match a sibling that merely shares a prefix', () => {
    expect(matchesRequestedField('nameserver', ['name'])).toBe(false)
  })

  it('drops numeric segments so a path reaches into every array element', () => {
    expect(matchesRequestedField('environments.0.name', ['environments.name'])).toBe(true)
  })

  it('drops numeric-looking object keys too, so no path can reach one', () => {
    expect(matchesRequestedField('vars.8080', ['vars'])).toBe(true)
    expect(matchesRequestedField('vars.8080', ['vars.8080'])).toBe(false)
  })
})

describe('parseFieldList', () => {
  it('splits and trims', () => {
    expect(parseFieldList(' id , name ')).toEqual(['id', 'name'])
  })
})
