import { describe, expect, it } from 'vite-plus/test'

import { sourceControlProviderTypeValues } from '../../src/api/schema.js'
import { SOURCE_PROVIDER_LABELS, SOURCE_PROVIDERS } from '../../src/core/source-providers.js'

// The flags refuse anything outside SOURCE_PROVIDERS, so a provider the API adds is refused
// locally until it is listed here too. This is how `github_enterprise` went missing.
describe('SOURCE_PROVIDERS', () => {
  it('lists every provider the API accepts, and nothing else', () => {
    expect(Object.values(SOURCE_PROVIDERS).sort()).toEqual(
      [...sourceControlProviderTypeValues].sort(),
    )
  })

  it('labels each one for the prompt', () => {
    expect(Object.keys(SOURCE_PROVIDER_LABELS).sort()).toEqual(
      [...sourceControlProviderTypeValues].sort(),
    )
  })
})
