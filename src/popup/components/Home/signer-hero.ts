import type { BindingPair, BindingQueryResult } from '../../../graph/types'
import { npubFromPubkey, pubkeyFromNpub } from '../../../identity/x-identity-row'
import { truncateNpub } from '../../../shared/format/text.ts'

const PUBKEY_HEX = /^[0-9a-f]{64}$/

function pushUnique(list: string[], seen: Set<string>, pubkey: string | undefined): void {
  const key = pubkey?.trim().toLowerCase()
  if (!key || seen.has(key)) return
  seen.add(key)
  list.push(key)
}

/**
 * Signer the hero shows before anyone picks. An active pair wins, then the
 * identity link, then the resolved signer. Nobody when the operator removed
 * the binding.
 */
export function currentHeroPubkey(
  result: BindingQueryResult | null,
): string | undefined {
  if (!result || result.none?.active) return undefined
  const active = result.pairs?.find((row) => row.active)?.pubkey?.trim()
  const link = result.identityLink?.trim()
  const resolved = result.resolvedSigner?.trim()
  const signer = active || link || resolved
  return signer ? signer.toLowerCase() : undefined
}

/** Pairs first, then network signers. Lowercase, no duplicates. */
export function searchableSignerPubkeys(
  result: BindingQueryResult | null,
): string[] {
  if (!result) return []
  const seen = new Set<string>()
  const ordered: string[] = []
  for (const row of result.pairs ?? []) pushUnique(ordered, seen, row.pubkey)
  for (const pubkey of result.networkSigners ?? []) {
    pushUnique(ordered, seen, pubkey)
  }
  return ordered
}

/** Full npub, `nostr:` link, or 64-hex pubkey. Else it is a name fragment. */
export function pubkeyFromSignerQuery(query: string): string | undefined {
  const trimmed = query.trim().replace(/^nostr:/i, '')
  const fromNpub = pubkeyFromNpub(trimmed)
  if (fromNpub) return fromNpub
  const hex = trimmed.toLowerCase()
  return PUBKEY_HEX.test(hex) ? hex : undefined
}

function signerMatches(
  pubkey: string,
  query: string,
  name: string | undefined,
): boolean {
  if (name?.trim().toLowerCase().includes(query)) return true
  if (pubkey.toLowerCase().includes(query)) return true
  const npub = npubFromPubkey(pubkey)
  if (npub?.includes(query)) return true
  return pubkeyFromSignerQuery(query) === pubkey.toLowerCase()
}

/** Keys whose name or npub matches. */
export function signerSearchHits(input: {
  query: string
  pubkeys: readonly string[]
  names: Readonly<Record<string, string | undefined>>
}): string[] {
  const query = input.query.trim().toLowerCase()
  if (!query) return []
  return input.pubkeys.filter((pubkey) =>
    signerMatches(
      pubkey,
      query,
      input.names[pubkey] ?? input.names[pubkey.toLowerCase()],
    ),
  )
}

/** Kind 0 name when it is known, otherwise a shortened npub. */
export function signerHeroLabel(
  pubkey: string,
  name: string | undefined,
): string {
  const trimmed = name?.trim()
  if (trimmed) return trimmed
  return truncateNpub(pubkey.trim().toLowerCase())
}

/** Signed-in user's one control for this avatar. */
export type SignerHeroOwnControl =
  | { action: 'cancel' }
  | { action: 'cancelAll' }
  | { action: 'hasBinding'; pubkey: string }
  | { action: 'noBinding' }

/** A pair that records a kind 37911 author. An identity-link placeholder does not. */
export function isKind37911Pair(pair: BindingPair): boolean {
  return pair.count > 0 || pair.authors.length > 0
}

function pubkeyKey(value: string | undefined): string | undefined {
  const key = value?.trim().toLowerCase()
  return key ? key : undefined
}

function viewerOwnPubkeys(
  pairs: readonly BindingPair[],
  viewer: string,
  yoursPubkey: string | undefined,
): string[] {
  const seen = new Set<string>()
  const keys: string[] = []
  const add = (pubkey: string | undefined): void => {
    const key = pubkeyKey(pubkey)
    if (!key || seen.has(key)) return
    seen.add(key)
    keys.push(key)
  }
  for (const row of pairs) {
    if (!isKind37911Pair(row)) continue
    const authored = row.authors.some((author) => pubkeyKey(author) === viewer)
    if (row.own || authored) add(row.pubkey)
  }
  add(yoursPubkey)
  return keys
}

/**
 * One control for the signed-in user. Absent when nobody is signed in.
 * An empty hero still says they have no binding, so Cancel is not
 * offered with nothing on the hero. More than one of their kind 37911
 * pairs is a single cancel once a signer is on the hero.
 */
export function signerHeroOwnControl(input: {
  signer: string | undefined
  viewerPubkey: string | undefined
  pairs: readonly BindingPair[]
  yoursPubkey?: string
}): SignerHeroOwnControl | undefined {
  const signer = pubkeyKey(input.signer)
  const viewer = pubkeyKey(input.viewerPubkey)
  if (!viewer) return undefined
  if (!signer) return { action: 'noBinding' }
  const own = viewerOwnPubkeys(input.pairs, viewer, input.yoursPubkey)
  if (own.length > 1) return { action: 'cancelAll' }
  const only = own[0]
  if (own.length === 1 && only) {
    if (only === signer) return { action: 'cancel' }
    return { action: 'hasBinding', pubkey: only }
  }
  return { action: 'noBinding' }
}
