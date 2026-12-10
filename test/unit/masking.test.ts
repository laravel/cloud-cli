import { describe, expect, it } from 'vite-plus/test'
import { createForm, MASK } from '@laravel/baton/core'
import { headlessUi } from '../../src/ui/headless.js'
import { maskConnection } from '../../src/core/sensitive.js'
import { maskEnvironmentVariables } from '../../src/models/environment.js'
import { ModelGatewayKeyModel } from '../../src/models/model-gateway-key.js'
import { WebhookEndpointModel } from '../../src/models/webhook-endpoint.js'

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

  // Baton leaves URLs alone; a Cloud connection's URL carries its password.
  it('masks a connection’s URL along with its secrets', () => {
    const connection = {
      hostname: 'db.example.com',
      password: 'hunter2',
      url: 'postgres://user:hunter2@db.example.com/main',
      nested: { database_uri: 'mysql://user:hunter2@db/main', port: 3306 },
    }

    expect(maskConnection(connection, false)).toEqual({
      hostname: 'db.example.com',
      password: MASK,
      url: MASK,
      nested: { database_uri: MASK, port: 3306 },
    })
    expect(maskConnection(connection, true)).toEqual(connection)
  })

  it('masks a Model gateway key, and leaves the absent one a listed key has absent', () => {
    const key = {
      id: 'mgk-1',
      name: 'production',
      key: 'lcai_secret',
      prefix: 'lcai_',
      lastFour: 'cret',
      accessLevel: 'external',
      budgetCents: null,
      budgetExhaustedAt: null,
      spendCents: null,
      budgetRemainingCents: null,
      budgetResetsAt: null,
      lastAccessedAt: null,
      revokedAt: null,
      createdAt: null,
      environmentIds: [],
      environments: [],
    }

    expect(ModelGatewayKeyModel.mask(key, false).key).not.toContain('secret')
    expect(ModelGatewayKeyModel.mask(key, true).key).toBe('lcai_secret')
    expect(ModelGatewayKeyModel.mask({ ...key, key: null }, false).key).toBeNull()
  })

  it('masks a webhook endpoint’s signing secret, and leaves a listed endpoint’s absent one null', () => {
    const endpoint = {
      id: 'a1b2c3d4',
      url: 'https://example.com/hooks/cloud',
      events: ['deployment.live'],
      enabled: true,
      lastDeliveryAt: null,
      lastOutcome: null,
      createdAt: null,
      secret: 'whsec_signing',
    }

    expect(WebhookEndpointModel.mask(endpoint, false).secret).toBe(MASK)
    expect(WebhookEndpointModel.mask(endpoint, true).secret).toBe('whsec_signing')
    expect(WebhookEndpointModel.mask({ ...endpoint, secret: null }, false).secret).toBeNull()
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
