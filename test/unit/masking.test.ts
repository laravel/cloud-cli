import { describe, expect, it } from 'vite-plus/test'
import { createForm } from '../../src/core/form.js'
import { headlessUi } from '../../src/ui/headless.js'
import {
  MASK,
  isSensitiveKey,
  mask,
  maskEnvironmentVariables,
  maskSensitiveKeys,
  maskWithSuffix,
} from '../../src/core/sensitive.js'

/**
 * Masking is the one place a mistake leaks something, and most of it only fires on a path that is
 * hard to reach by hand — a headless validation failure, or `--show-sensitive` on a nested model.
 */

describe('sensitive values', () => {
  it('matches every key that names a secret', () => {
    for (const key of [
      'password',
      'SECRET',
      'api_token',
      'credentials',
      'private_key',
      'dsn',
      'url',
      'URI',
    ]) {
      expect(isSensitiveKey(key), key).toBe(true)
    }

    for (const key of ['name', 'region', 'id', 'key', 'size']) {
      expect(isSensitiveKey(key), key).toBe(false)
    }
  })

  it('leaves null alone, so absence stays tellable from a masked value', () => {
    expect(mask(null, false)).toBeNull()
    expect(mask('hunter2', false)).toBe(MASK)
    expect(mask('hunter2', true)).toBe('hunter2')
  })

  it('keeps a suffix so two tokens stay tellable apart', () => {
    expect(maskWithSuffix('abcdefghij', false)).toBe(`${MASK}ghij`)
    expect(maskWithSuffix('abcd', false)).toBe(MASK)
    expect(maskWithSuffix('abcdefghij', true)).toBe('abcdefghij')
  })

  it('recurses into a nested map before checking the key', () => {
    const connection = {
      hostname: 'db.example.com',
      password: 'hunter2',
      nested: { token: 'abc', port: 3306 },
      empty: null,
    }

    expect(maskSensitiveKeys(connection, false)).toEqual({
      hostname: 'db.example.com',
      password: MASK,
      nested: { token: MASK, port: 3306 },
      empty: null,
    })

    expect(maskSensitiveKeys(connection, true)).toEqual(connection)
  })

  it('blanks every environment variable value', () => {
    const variables = [{ key: 'APP_ENV', value: 'production' }]

    expect(maskEnvironmentVariables(variables, false)).toEqual([{ key: 'APP_ENV', value: MASK }])
    expect(maskEnvironmentVariables(variables, true)).toEqual(variables)
  })
})

describe('a headless validation failure', () => {
  const form = (flags: Record<string, unknown>) =>
    createForm({ flags, args: {}, interactive: false, wantsJson: true, ui: headlessUi })

  const rejected = async (sensitive: boolean, flags: Record<string, unknown>) => {
    const written: string[] = []
    const original = process.stderr.write.bind(process.stderr)

    process.stderr.write = ((chunk: string) => {
      written.push(String(chunk))

      return true
    }) as typeof process.stderr.write

    try {
      const subject = form(flags)

      await subject
        .submit(async () => {
          await subject.field<string>('value', { sensitive, prompt: () => Promise.resolve('') })

          const { CloudApiError } = await import('../../src/api/errors.js')

          throw new CloudApiError(422, 'Too long.', { fields: { value: ['Too long.'] } })
        })
        .catch(() => undefined)
    } finally {
      process.stderr.write = original
    }

    return written.join('')
  }

  it('does not quote a value marked sensitive', async () => {
    const output = await rejected(true, { value: 'hunter2' })

    expect(output).not.toContain('hunter2')
    expect(output).toContain(MASK)
  })

  it('still quotes one that is not, which is the whole point of the payload', async () => {
    const output = await rejected(false, { value: 'my-app' })

    expect(output).toContain('my-app')
  })
})
