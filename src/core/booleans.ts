import { Flags } from '@oclif/core'

/**
 * The words a flag may use for yes and no.
 *
 * The common spellings, so `--is-public=yes` works in a script as well as `--is-public=true`. A
 * word outside the list is refused rather than read as false: a typo is not an answer.
 */
const WORDS = new Map<string, boolean>([
  ['true', true],
  ['1', true],
  ['yes', true],
  ['on', true],
  ['false', false],
  ['0', false],
  ['no', false],
  ['off', false],
])

/** `undefined` when the word is not one of ours, so a caller can refuse it by name. */
export const booleanWord = (raw: string): boolean | undefined => WORDS.get(raw.trim().toLowerCase())

/** For a value that is already a boolean from a prompt, or a word from a flag. */
export const isTrue = (value: unknown): boolean =>
  value === true || (typeof value === 'string' && booleanWord(value) === true)

/**
 * A yes-or-no flag, spelled `--is-public=true`.
 *
 * It stays a string, `'true'` or `'false'`, rather than becoming a boolean. The update commands
 * test flags for presence by truthiness and by `typeof … === 'string'`, and a real `false` would
 * read as "not passed" in both — `--is-public=false` doing nothing at all. Canonical strings keep
 * that plumbing honest and leave every parser downstream with two values to handle.
 */
export const booleanFlag = Flags.custom<'true' | 'false'>({
  helpValue: '<true|false>',
  parse: async (raw) => {
    const value = booleanWord(raw)

    if (value === undefined) {
      throw new Error(`Expected true or false (or yes/no, on/off, 1/0), not "${raw}".`)
    }

    return value ? 'true' : 'false'
  },
})
