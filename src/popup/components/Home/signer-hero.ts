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
 * identity link, then the resolved signer.
 */
export function currentHeroPubkey(
  result: BindingQueryResult | null,
): string | undefined {
  if (!result) return undefined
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

/** Profile batch: the current signer, then the searchable list. */
export function signerPubkeysToLoad(
  result: BindingQueryResult | null,
): string[] {
  const ordered = searchableSignerPubkeys(result)
  const current = currentHeroPubkey(result)
  if (!current || ordered.includes(current)) return ordered
  return [current, ...ordered]
}

/** Full npub or 64-hex pubkey. Anything else is a name fragment. */
export function pubkeyFromSignerQuery(query: string): string | undefined {
  const trimmed = query.trim()
  const fromNpub = pubkeyFromNpub(trimmed)
  if (fromNpub) return fromNpub
  const hex = trimmed.toLowerCase()
  return PUBKEY_HEX.test(hex) ? hex : undefined
}

/**
 * Pubkey to load from relays. Undefined when the query is not a full key,
 * or that key is already on this avatar's pairs or network signers.
 */
export function externalSignerQuery(
  query: string,
  known: ReadonlySet<string>,
): string | undefined {
  const pubkey = pubkeyFromSignerQuery(query)
  if (!pubkey) return undefined
  for (const key of known) {
    if (key.trim().toLowerCase() === pubkey) return undefined
  }
  return pubkey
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

/** Local name/npub hits, then an external pubkey that was not in the list. */
export function signerSearchHits(input: {
  query: string
  pubkeys: readonly string[]
  names: Readonly<Record<string, string | undefined>>
  external?: string
}): string[] {
  const query = input.query.trim().toLowerCase()
  if (!query) return []
  const hits = input.pubkeys.filter((pubkey) =>
    signerMatches(
      pubkey,
      query,
      input.names[pubkey] ?? input.names[pubkey.toLowerCase()],
    ),
  )
  const external = input.external?.trim().toLowerCase()
  if (external && !hits.some((pubkey) => pubkey.toLowerCase() === external)) {
    hits.push(external)
  }
  return hits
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

/** `none` is an identity link or an empty hero: no kind 32011 is in use. */
export type SignerHeroBindingState = 'current' | 'subbinding' | 'none'

/** Signed-in user's one control for this avatar. */
export type SignerHeroOwnControl =
  | { action: 'cancel' }
  | { action: 'cancelAll' }
  | { action: 'hasBinding'; pubkey: string }
  | { action: 'noBinding' }

/** A pair that records a kind 32011 author. An identity-link placeholder does not. */
export function isKind32011Pair(pair: BindingPair): boolean {
  return pair.count > 0 || pair.authors.length > 0
}

function pubkeyKey(value: string | undefined): string | undefined {
  const key = value?.trim().toLowerCase()
  return key ? key : undefined
}

/**
 * Active kind 32011: the binding in use. Any other published pair on the
 * hero is a subbinding. `none` when this signer is not a kind 32011,
 * including a confirmed identity link with no bind, or the hero is empty.
 */
export function signerHeroBindingState(
  signer: string | undefined,
  pairs: readonly BindingPair[],
): SignerHeroBindingState {
  const key = pubkeyKey(signer)
  const pair = key
    ? pairs.find((row) => pubkeyKey(row.pubkey) === key && isKind32011Pair(row))
    : undefined
  if (pair) return pair.active ? 'current' : 'subbinding'
  if (key && pairs.some(isKind32011Pair)) return 'subbinding'
  return 'none'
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
    if (!isKind32011Pair(row)) continue
    const authored = row.authors.some((author) => pubkeyKey(author) === viewer)
    if (row.own || authored) add(row.pubkey)
  }
  add(yoursPubkey)
  return keys
}

/**
 * One control for the signed-in user. Absent when nobody is signed in.
 * An empty hero still says they have no binding, so Cancel is not
 * offered with nothing on the hero. More than one of their kind 32011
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
