import { describe, expect, it } from 'vite-plus/test'
import { booleanWord, isTrue } from '../../src/core/booleans.js'

describe('booleanWord', () => {
  it('reads the words FILTER_VALIDATE_BOOLEAN did, in any case', () => {
    for (const word of ['true', 'TRUE', '1', 'yes', 'Yes', 'on', ' on ']) {
      expect(booleanWord(word), word).toBe(true)
    }

    for (const word of ['false', 'False', '0', 'no', 'NO', 'off']) {
      expect(booleanWord(word), word).toBe(false)
    }
  })

  it('answers undefined for anything else, including prototype keys', () => {
    for (const word of ['', 'ture', '2', 'y', 'constructor', 'toString']) {
      expect(booleanWord(word), word).toBeUndefined()
    }
  })
})

describe('isTrue', () => {
  it('takes a prompt boolean or a flag word', () => {
    expect(isTrue(true)).toBe(true)
    expect(isTrue('yes')).toBe(true)
    expect(isTrue(false)).toBe(false)
    expect(isTrue('off')).toBe(false)
    expect(isTrue(undefined)).toBe(false)
    expect(isTrue(1)).toBe(false)
  })
})
