import { CloudError } from './errors.js'
import type { ResolverContext } from './resolvers.js'

/**
 * The organization's public key, and the one thing done with it. Cloud rejects a plaintext secret,
 * so a value is sealed here and never leaves the machine readable.
 */

export type SecretPublicKey = {
  id: string
  /** Seals a value so only Cloud can open it. */
  encrypt: (value: string) => string
}

export async function fetchPublicKey(context: ResolverContext): Promise<SecretPublicKey> {
  // Imported here so the crypto only loads for the two commands that seal anything.
  const { sealBase64 } = await import('./sealed-box.js')
  const { data } = await context.client.GET('/secrets/public-key')

  if (data === undefined) {
    throw new CloudError('Laravel Cloud did not return a public key for this organization.')
  }

  const publicKey = data.data.attributes?.public_key ?? ''

  return { id: data.data.id, encrypt: (value) => sealBase64(value, publicKey) }
}
