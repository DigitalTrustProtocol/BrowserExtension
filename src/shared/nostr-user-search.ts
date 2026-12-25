import { npubFromPubkey } from '../identity/x-identity-row'
import type { SignerRecord } from '../storage/types'

/** One stored Nostr user in the picker. */
export interface NostrUserHit {
  /** 64 lowercase hex. */
  pubkey: string
  name?: string
  picture?: string
}

export const NOSTR_USER_HITS_MAX = 50

/**
 * How well a stored profile matches: 0 name starts with the text, 1 a word in
 * the name does, 2 the name contains it, 3 the key does. Undefined is no
 * match. Blank text matches every named profile.
 */
export function nostrUserRanker(
  query: string,
): (record: SignerRecord) => number | undefined {
  const text = query.trim().toLowerCase()
  const keyLike = text.length >= 4
  return (record) => {
    const names = [record.displayName, record.name]
      .map((name) => name?.trim().toLowerCase())
      .filter((name): name is string => !!name)
    if (!text) return names.length > 0 ? 0 : undefined
    let best: number | undefined
    for (const name of names) {
      const at = name.indexOf(text)
      if (at < 0) continue
      const rank = at === 0 ? 0 : name[at - 1] === ' ' ? 1 : 2
      if (best === undefined || rank < best) best = rank
    }
    if (best !== undefined) return best
    if (!keyLike) return undefined
    if (record.pubkey.includes(text)) return 3
    return npubFromPubkey(record.pubkey)?.includes(text) ? 3 : undefined
  }
}
