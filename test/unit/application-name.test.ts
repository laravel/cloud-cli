import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import {
  validateApplicationName,
  validateApplicationSlug,
} from '../../src/core/application-name.js'

const spec = JSON.parse(readFileSync('openapi/cloud-api.json', 'utf8')) as {
  components: {
    schemas: {
      UpdateApplicationRequest: {
        properties: {
          name: { pattern: string; minLength: number; maxLength: number }
          slug: { minLength: number; maxLength: number }
        }
      }
    }
  }
}

const { name, slug } = spec.components.schemas.UpdateApplicationRequest.properties

// PCRE's `\p{Latin}` is JavaScript's `\p{Script=Latin}`.
const specPattern = new RegExp(name.pattern.replace('\\p{Latin}', '\\p{Script=Latin}'), 'u')

const accepted = (value: string): boolean =>
  specPattern.test(value) && value.length >= name.minLength && value.length <= name.maxLength

describe('validateApplicationName', () => {
  it.each([
    'Shop',
    'AB',
    "Joe's Café",
    'Acme, Inc.',
    'R&D (beta)',
    'Ship it!',
    'Store #2',
    'C++ API',
    'Docs: v2',
    'team@acme',
    'storefront-v2_final',
  ])('accepts %j, as the API does', (value) => {
    expect(accepted(value)).toBe(true)
    expect(validateApplicationName(value)).toBeUndefined()
  })

  it.each(['A', 'x'.repeat(41), 'Shop/Store', 'Shop?', 'Shop*', 'Магазин', 'Shop%'])(
    'refuses %j, as the API does',
    (value) => {
      expect(accepted(value)).toBe(false)
      expect(validateApplicationName(value)).toBeTypeOf('string')
    },
  )
})

describe('validateApplicationSlug', () => {
  it('takes the shortest slug the API does', () => {
    expect(validateApplicationSlug('x'.repeat(slug.minLength))).toBeUndefined()
    expect(validateApplicationSlug('x'.repeat(slug.minLength - 1))).toBeTypeOf('string')
  })

  it('takes the longest slug the API does', () => {
    expect(validateApplicationSlug('x'.repeat(slug.maxLength))).toBeUndefined()
    expect(validateApplicationSlug('x'.repeat(slug.maxLength + 1))).toBeTypeOf('string')
  })
})
