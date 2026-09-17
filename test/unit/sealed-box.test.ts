import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vite-plus/test'
import { sealBase64 } from '../../src/core/sealed-box.js'

/**
 * A sealed box cannot be opened by whoever sealed it, so the only real check is to hand one to
 * libsodium — the implementation Cloud opens ours with. `php -r` is just the shortest way to reach
 * it: libsodium generates the key pair and opens the box, and a wrong nonce or a wrong shared key
 * surfaces here rather than as a secret Cloud silently cannot decrypt.
 */

const php = (script: string): string =>
  execFileSync('php', ['-r', script], { encoding: 'utf8' }).trim()

const available = (): boolean => {
  try {
    return php('echo function_exists("sodium_crypto_box_seal_open") ? "yes" : "no";') === 'yes'
  } catch {
    return false
  }
}

describe.skipIf(!available())('sealBase64', () => {
  it.each([
    ['a plain value', 'STRIPE_KEY_VALUE'],
    ['an empty value', ''],
    ['multibyte text', 'pässwörd-🔐-ünïcode'],
    ['a long value', 'x'.repeat(5000)],
  ])('seals %s so libsodium can open it', (_name, value) => {
    const keypair = php('echo base64_encode(sodium_crypto_box_keypair());')
    const publicKey = php(
      `echo base64_encode(sodium_crypto_box_publickey(base64_decode("${keypair}")));`,
    )

    const sealed = sealBase64(value, publicKey)

    const opened = php(
      `echo sodium_crypto_box_seal_open(base64_decode("${sealed}"), base64_decode("${keypair}"));`,
    )

    expect(opened).toBe(value)
  })

  it('rejects a public key that is not X25519', () => {
    expect(() => sealBase64('value', Buffer.from('too short').toString('base64'))).toThrow(
      'not a valid X25519 public key',
    )
  })
})
