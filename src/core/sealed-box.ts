import { hsalsa, xsalsa20poly1305 } from '@noble/ciphers/salsa.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { blake2b } from '@noble/hashes/blake2.js'

/**
 * A libsodium sealed box, which Node has no equivalent of.
 *
 * A sealed box is an anonymous `crypto_box`: throw away a fresh key pair after one message, and
 * prepend its public half so the recipient can derive the same shared secret. Nobody — including
 * whoever sealed it — can open it again.
 *
 * Cloud rejects plaintext secrets, so a mistake here is a secret Cloud cannot decrypt rather than
 * a secret sent in the clear — silent either way. `test/unit/sealed-box.test.ts` hands each box to
 * a real libsodium to be opened, which is the only check that means anything: nothing can open its
 * own sealed box.
 */

/** "expand 32-byte k", as the four little-endian words HSalsa20 takes it in. */
const SIGMA = Uint32Array.of(0x61707865, 0x3320646e, 0x79622d32, 0x6b206574)

const NONCE_BYTES = 24

export function seal(message: Uint8Array, recipientPublicKey: Uint8Array): Uint8Array {
  const ephemeralSecret = x25519.utils.randomSecretKey()
  const ephemeralPublic = x25519.getPublicKey(ephemeralSecret)

  // The nonce is derived rather than random: the ephemeral key is used once, so the pair can
  // never repeat, and the recipient has to be able to recompute it from the box alone.
  const nonce = blake2b(concat(ephemeralPublic, recipientPublicKey), { dkLen: NONCE_BYTES })
  const shared = sharedKey(ephemeralSecret, recipientPublicKey)
  const box = xsalsa20poly1305(shared, nonce).encrypt(message)

  return concat(ephemeralPublic, box)
}

/** `crypto_box_beforenm`: the raw X25519 secret is hashed before it is used as a key. */
function sharedKey(secretKey: Uint8Array, publicKey: Uint8Array): Uint8Array {
  const secret = words(x25519.getSharedSecret(secretKey, publicKey))
  const derived = new Uint32Array(8)

  hsalsa(SIGMA, secret, new Uint32Array(4), derived)

  return bytes(derived)
}

function concat(first: Uint8Array, second: Uint8Array): Uint8Array {
  const joined = new Uint8Array(first.length + second.length)

  joined.set(first)
  joined.set(second, first.length)

  return joined
}

/** Little-endian both ways, which is what Salsa reads and writes regardless of the host. */
function words(from: Uint8Array): Uint32Array {
  const view = new DataView(from.buffer, from.byteOffset, from.byteLength)
  const to = new Uint32Array(from.length / 4)

  for (let index = 0; index < to.length; index += 1) {
    to[index] = view.getUint32(index * 4, true)
  }

  return to
}

function bytes(from: Uint32Array): Uint8Array {
  const to = new Uint8Array(from.length * 4)
  const view = new DataView(to.buffer)

  for (let index = 0; index < from.length; index += 1) {
    view.setUint32(index * 4, from[index] ?? 0, true)
  }

  return to
}

/** What the API takes: base64 in, base64 out. */
export function sealBase64(value: string, publicKeyBase64: string): string {
  const publicKey = Buffer.from(publicKeyBase64, 'base64')

  if (publicKey.length !== 32) {
    throw new Error('The secrets public key returned by Cloud is not a valid X25519 public key.')
  }

  return Buffer.from(seal(new TextEncoder().encode(value), publicKey)).toString('base64')
}
