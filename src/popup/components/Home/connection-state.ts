import type { BindingQueryResult } from '../../../graph/types'
import { currentHeroPubkey, isKind32011Pair } from './signer-hero'

/**
 * Why this X user and this Nostr user are shown together.
 * `other` means a different Nostr user is the one in use.
 */
export type ConnectionState =
  | 'verified'
  | 'people'
  | 'bio'
  | 'other'
  | 'none'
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
  if (!key) return { state: 'empty', count: 0 }
  const pair = result?.pairs?.find(
    (row) => row.pubkey.trim().toLowerCase() === key && isKind32011Pair(row),
  )
  const count = pair?.count ?? 0
  const inBio = result?.identityLink.trim().toLowerCase() === key
  if (inBio && result?.verified) return { state: 'verified', count }
  if (pair?.active) return { state: 'people', count }
  if (inBio) return { state: 'bio', count }
  const current = currentHeroPubkey(result)
  if (current && current !== key) return { state: 'other', count }
  return { state: pair ? 'people' : 'none', count }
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
    case 'none':
    case 'empty':
      return ''
    default: {
      const _exhaustive: never = state
      return _exhaustive
    }
  }
}
