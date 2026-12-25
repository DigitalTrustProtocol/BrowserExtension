import { describe, expect, it } from 'vitest'
import { npubFromPubkey } from '../identity/x-identity-row'
import type { SignerRecord } from '../storage/types'
import { nostrUserRanker } from './nostr-user-search'

const key = 'ab'.repeat(32)

function signer(fields: Partial<SignerRecord>): SignerRecord {
  return { pubkey: key, ...fields } as SignerRecord
}

describe('nostrUserRanker', () => {
  it('ranks a name start, a later word, then any part of the name', () => {
    const rank = nostrUserRanker(' Lov ')
    expect(rank(signer({ name: 'lovelace' }))).toBe(0)
    expect(rank(signer({ displayName: 'Ada Lovelace' }))).toBe(1)
    expect(rank(signer({ name: 'glove' }))).toBe(2)
    expect(rank(signer({ name: 'ada' }))).toBeUndefined()
    expect(rank(signer({ displayName: 'Glove', name: 'lovelace' }))).toBe(0)
  })

  it('matches part of a key only when enough of it is typed', () => {
    const npub = npubFromPubkey(key)!
    expect(nostrUserRanker(npub)(signer({ name: 'Ada' }))).toBe(3)
    expect(nostrUserRanker(key.toUpperCase())(signer({}))).toBe(3)
    expect(nostrUserRanker('abab')(signer({}))).toBe(3)
    expect(nostrUserRanker('aba')(signer({}))).toBeUndefined()
  })

  it('offers every named profile before anything is typed', () => {
    expect(nostrUserRanker('')(signer({ name: 'Ada' }))).toBe(0)
    expect(nostrUserRanker('')(signer({ name: ' ' }))).toBeUndefined()
  })
})
