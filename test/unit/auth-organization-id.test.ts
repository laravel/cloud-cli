import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { organizationId } from '../../src/commands/auth.js'
import { one, organization } from '../helpers/fixtures.js'
import { type StubApi, stubApi } from '../helpers/stub-api.js'

let api: StubApi

beforeAll(async () => {
  api = await stubApi({
    'GET /meta/organization': ({ headers }: { headers: Record<string, string> }) => {
      switch (headers.authorization) {
        case 'Bearer revoked':
          return { status: 401, body: { message: 'Unauthenticated.' } }
        case 'Bearer busy':
          return { status: 503, body: { message: 'Service Unavailable' } }
        case 'Bearer throttled':
          return { status: 429, body: { message: 'Too Many Attempts.' } }
        default:
          return one(organization())
      }
    },
  })

  process.env.CLOUD_BASE_URL = api.baseUrl
})

afterAll(async () => {
  await api.close()
})

describe('auth, keying saved tokens', () => {
  it('keys an accepted token by its organization', async () => {
    expect(await organizationId('good')).toBe(organization().id)
  })

  it('drops a token the API rejected', async () => {
    expect(await organizationId('revoked')).toBeNull()
  })

  it('keeps a token whose lookup failed for some other reason', async () => {
    expect(await organizationId('busy')).toBe('busy')
    expect(await organizationId('throttled')).toBe('throttled')
  })
})
