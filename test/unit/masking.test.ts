import { describe, expect, it } from 'vite-plus/test'
import { createForm } from '../../src/core/form.js'
import { headlessUi } from '../../src/ui/headless.js'
import { MASK } from '@laravel/nib/contract'
import { maskEnvironmentVariables } from '../../src/models/environment.js'

/**
 * Masking is the one place a mistake leaks something, and most of it only fires on a path that is
 * hard to reach by hand — a headless validation failure, or `--show-sensitive` on a nested model.
 */

describe('sensitive values', () => {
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
