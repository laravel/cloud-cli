import { describe, expect, it } from 'vite-plus/test'
import { EnvironmentModel, siteUrl } from '../../src/models/environment.js'
import { environment, rel, res } from '../helpers/fixtures.js'

const withPrimaryDomain = (hostname: string, ssl: string) => {
  const resource = {
    ...environment(),
    relationships: { primaryDomain: rel('domains', 'domain-1') },
  }
  const domain = res('domains', 'domain-1', {
    name: 'store.example.com',
    hostname_status: hostname,
    ssl_status: ssl,
  })

  return EnvironmentModel.fromResource(resource as never, [domain] as never)
}

describe('siteUrl', () => {
  it('opens the primary custom domain once its hostname and certificate verify', () => {
    expect(siteUrl(withPrimaryDomain('verified', 'verified'))).toBe('https://store.example.com')
  })

  it('keeps the vanity domain while either is still pending', () => {
    expect(siteUrl(withPrimaryDomain('verified', 'pending'))).toBe(
      'https://store-production.laravel.cloud',
    )
    expect(siteUrl(withPrimaryDomain('pending', 'verified'))).toBe(
      'https://store-production.laravel.cloud',
    )
  })

  it('keeps the vanity domain with no primary domain', () => {
    expect(siteUrl(EnvironmentModel.fromResource(environment() as never, []))).toBe(
      'https://store-production.laravel.cloud',
    )
  })
})
