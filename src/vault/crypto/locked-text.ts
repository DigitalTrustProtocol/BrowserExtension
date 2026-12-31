/**
 * Text locked with a password, for the recovery phrase in a recovery file.
 * NIP-49 has room for a key only. This uses the same method: scrypt and
 * XChaCha20-Poly1305.
 *
 * base64(salt(16) || nonce(24) || ciphertext)
 *
 * @module vault/crypto/locked-text
 */

import { xchacha20poly1305 } from '@noble/ciphers/chacha.js'
import { DEFAULT_LOG_N, deriveScryptKey } from './nip49.ts'
import { arrayToBase64, base64ToArray, concatBytes, randomBytes } from './utils.ts'

const SALT_BYTES = 16
const HEAD_BYTES = SALT_BYTES + 24

export async function lockText(text: string, password: string): Promise<string> {
  const head = randomBytes(HEAD_BYTES)
  const plain = new TextEncoder().encode(text)
  const key = await deriveScryptKey(password, head.slice(0, SALT_BYTES), DEFAULT_LOG_N)
  try {
    const locked = xchacha20poly1305(key, head.slice(SALT_BYTES)).encrypt(plain)
    return arrayToBase64(concatBytes(head, locked))
  } finally {
    plain.fill(0)
    key.fill(0)
  }
}

/** Throws when the password is wrong or the text was changed. */
export async function unlockText(locked: string, password: string): Promise<string> {
  const bytes = base64ToArray(locked)
  const key = await deriveScryptKey(password, bytes.slice(0, SALT_BYTES), DEFAULT_LOG_N)
  try {
    const plain = xchacha20poly1305(key, bytes.slice(SALT_BYTES, HEAD_BYTES)).decrypt(
      bytes.slice(HEAD_BYTES),
    )
    return new TextDecoder().decode(plain)
  } finally {
    key.fill(0)
  }
}
