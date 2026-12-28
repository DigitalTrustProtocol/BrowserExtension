import type { BindingQueryResult } from '../../../graph/types'
import { currentHeroPubkey, isKind37911Pair } from './signer-hero'

/**
 * Why this X user and this Nostr user are shown together.
 * `other` means a different Nostr user is the one in use. `removed` means the
 * operator said that this X user has no Nostr user.
 */
export type ConnectionState =
  | 'verified'
  | 'people'
  | 'bio'
  | 'other'
  | 'none'
  | 'removed'
  | 'empty'

export interface Connection {
  state: ConnectionState
  /** People who confirmed this pair. */
  count: number
}

export function connectionFor(
  result: BindingQueryResult | null,
  signer: string | undefined,
): Connection {
  const key = signer?.trim().toLowerCase()
  const removed = result?.none?.active === true
  if (!key) return { state: removed ? 'removed' : 'empty', count: 0 }
  const pair = result?.pairs?.find(
    (row) => row.pubkey.trim().toLowerCase() === key && isKind37911Pair(row),
  )
  const count = pair?.count ?? 0
  if (removed) return { state: 'removed', count }
  const inBio = result?.identityLink.trim().toLowerCase() === key
  if (inBio && result?.verified && !result.overruled) {
    return { state: 'verified', count }
  }
  if (pair?.active) return { state: 'people', count }
  const current = currentHeroPubkey(result)
  if (current && current !== key) return { state: 'other', count }
  if (inBio) return { state: 'bio', count }
  return { state: pair ? 'people' : 'none', count }
}

/** What each side says about the other, whatever pair is in use. */
export interface PairEvidence {
  /** The X bio names this Nostr user. */
  bio: boolean
  /** This Nostr user names the X user. */
  claim: boolean
}

export function pairEvidence(
  result: BindingQueryResult | null,
  signer: string,
): PairEvidence {
  const key = signer.trim().toLowerCase()
  return {
    bio: !!key && result?.identityLink.trim().toLowerCase() === key,
    claim: !!key && (result?.selfClaims?.includes(key) ?? false),
  }
}

/** Who names this pair: the walk's authors, and the Nostr user itself. */
export function pairAuthors(
  result: BindingQueryResult | null,
  signer: string,
): string[] {
  const key = signer.trim().toLowerCase()
  const authors =
    result?.pairs?.find((row) => row.pubkey.toLowerCase() === key)?.authors ??
    []
  if (!pairEvidence(result, key).claim || authors.includes(key)) {
    return [...authors]
  }
  return [key, ...authors]
}

type Translate = (
  key: string,
  params?: Record<string, string | number>,
) => string

/** Short status beside a connected user. Empty when there is nothing to say. */
export function connectionNote(
  connection: Connection,
  translate: Translate,
): string {
  const { state, count } = connection
  switch (state) {
    case 'verified':
      return translate('panel.binding.verified')
    case 'bio':
      return translate('panel.binding.fromBio')
    case 'other':
      return translate('panel.binding.heroSubbinding')
    case 'people':
      return translate('panel.binding.count', { count })
    case 'removed':
      return translate('panel.binding.removed')
    case 'none':
    case 'empty':
      return ''
    default: {
      const _exhaustive: never = state
      return _exhaustive
    }
  }
}
