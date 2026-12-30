import type { BindingQueryResult, TrustResolution } from '../../../graph/types'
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
  /** As many people name another Nostr user, so no pair is in use. */
  contested?: boolean
  /** The operator is one of them. */
  own?: boolean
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
  const own = pair?.own || result?.yours?.pubkey.toLowerCase() === key
  const people = { state: 'people', count, ...(own ? { own } : {}) } as const
  if (removed) return { state: 'removed', count }
  const inBio = result?.identityLink.trim().toLowerCase() === key
  if (inBio && result?.verified && !result.overruled) {
    return { state: 'verified', count }
  }
  if (pair?.active) return people
  const current = currentHeroPubkey(result)
  if (current && current !== key) return { state: 'other', count }
  if (inBio) return { state: 'bio', count }
  return pair
    ? { ...people, contested: true }
    : { state: 'none', count }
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
      return connection.own
        ? translate('panel.binding.confirmedByYou')
        : translate('panel.binding.count', { count })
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

/** The answer of the binding panel. Unlike the note it always says something. */
export function connectionAnswer(
  connection: Connection,
  translate: Translate,
): { text: string; resolution?: TrustResolution } {
  switch (connection.state) {
    case 'verified':
      return { text: connectionNote(connection, translate), resolution: 'trusted' }
    case 'people':
      return {
        text: connectionNote(connection, translate),
        resolution: connection.contested ? 'mixed' : 'trusted',
      }
    case 'none':
      return { text: translate('panel.binding.notConfirmed') }
    case 'empty':
      return { text: translate('panel.binding.notConnected') }
    default:
      return { text: connectionNote(connection, translate) }
  }
}
