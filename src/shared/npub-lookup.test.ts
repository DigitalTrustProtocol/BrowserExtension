import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { describe, expect, it } from 'vitest'
import { normalizeNpubOrHex } from './npub-lookup'

function npubPair() {
  const hex = getPublicKey(generateSecretKey()).toLowerCase()
  const npub = nip19.npubEncode(hex).toLowerCase()
  return { hex, npub }
}

describe('npub lookup', () => {
  it('normalizes hex and bech32 to the same pair', () => {
    const { hex, npub } = npubPair()
    expect(normalizeNpubOrHex(hex)).toEqual({ hex, npub })
    expect(normalizeNpubOrHex(npub)).toEqual({ hex, npub })
  })

  it('returns nothing for a value that is neither hex nor npub', () => {
    expect(normalizeNpubOrHex('not-a-key')).toEqual({})
  })
})
