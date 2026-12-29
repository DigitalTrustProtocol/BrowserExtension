import type { Filter } from 'nostr-tools'
import { RATING_STATEMENT_KIND } from '../lib/nostr/kind-37914'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-37911'
import { RELAY_LIST_KIND } from '../lib/nostr/kind-10002'
import { X_TRUST_SCOPE } from '../shared/x-identity'
import { TRUST_STATEMENT_KIND } from './graph'

/** Default batch size for `#i` subject filters (relay limits vary). */
export const X_TRUST_SUBJECT_FILTER_BATCH = 20

/** Authors per REQ. Public relays accept more than 1,000. */
export const AUTHOR_SYNC_FILTER_BATCH = 200

/**
 * Author groups in live subscriptions. Each takes one subscription per kind,
 * and some relays accept 20 in all.
 */
const LIVE_AUTHOR_GROUPS = 4

/** Page size for `until` pagination of saturated REQs. */
export const SYNC_PAGE_SIZE = 200

/**
 * For one second with more claims than a page. Most relays give 500 at most, and
 * what is left of that second cannot be asked for.
 */
export const SAME_SECOND_PAGE_SIZE = 500

/**
 * The least a relay gives when it holds more. Some give 100 however many are
 * asked for, so a page of that size is not known to be the last.
 */
export const SMALLEST_RELAY_PAGE = 100

/**
 * Pull kind `37909` events authored by one pubkey.
 * The event has no scope tag, so this filter does not send `#s`.
 */
export function buildAuthorTrustSyncFilter(
  author: string,
  since?: number,
  until?: number,
): Filter {
  return buildAuthorsTrustSyncFilter([author], since, until)
}

/**
 * Pull kind `37909` events authored by these pubkeys.
 * The kind has no `s` tag, so the filter does not ask for `#s`.
 */
export function buildAuthorsTrustSyncFilter(
  authors: readonly string[],
  since?: number,
  until?: number,
): Filter {
  const unique = uniqueHexAuthors(authors)
  if (unique.length === 0) {
    throw new Error('At least one author is required')
  }
  return {
    kinds: [TRUST_STATEMENT_KIND],
    authors: unique,
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
  }
}

/**
 * Kind 37910 or 37911 for authors already on the 37909 frontier.
 * `#s=x.com`. These requests do not expand hops.
 */
export function buildAuthorsScopedKindSyncFilter(
  kind: typeof AVATAR_TRUST_KIND | typeof BINDING_STATEMENT_KIND,
  authors: readonly string[],
  since?: number,
  until?: number,
): Filter {
  const unique = uniqueHexAuthors(authors)
  if (unique.length === 0) {
    throw new Error('At least one author is required')
  }
  return {
    kinds: [kind],
    authors: unique,
    '#s': [X_TRUST_SCOPE],
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
  }
}
export function buildAuthorRatingSyncFilter(
  author: string,
  since?: number,
  until?: number,
): Filter {
  return buildAuthorsRatingSyncFilter([author], since, until)
}

/**
 * Multi-author kind `37914` pull. Requests `#s=x.com`. Global `*` ratings
 * stay off this pull; ingest still validates with `isEligibleXRatingScope`.
 */
export function buildAuthorsRatingSyncFilter(
  authors: readonly string[],
  since?: number,
  until?: number,
): Filter {
  const unique = uniqueHexAuthors(authors)
  if (unique.length === 0) {
    throw new Error('At least one author is required')
  }
  return {
    kinds: [RATING_STATEMENT_KIND],
    authors: unique,
    '#s': [X_TRUST_SCOPE],
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
  }
}

/** Relay lists (kind 10002) of these authors. */
export function buildAuthorsRelayListSyncFilter(
  authors: readonly string[],
  since?: number,
  until?: number,
): Filter {
  const unique = uniqueHexAuthors(authors)
  if (unique.length === 0) {
    throw new Error('At least one author is required')
  }
  return {
    kinds: [RELAY_LIST_KIND],
    authors: unique,
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
  }
}

/** Author-unfiltered live/global kind pull. */
export function buildGlobalKindSyncFilter(
  kind: number,
  since?: number,
  extra?: Omit<Filter, 'kinds' | 'since'>,
): Filter {
  return {
    kinds: [kind],
    ...extra,
    ...(since === undefined ? {} : { since }),
  }
}

/**
 * Avatar trust and binds for specific X accounts. Posts are ratings only.
 */
export function buildXAccountTrustDiscoveryFilter(
  twitterIds: readonly string[],
  since?: number,
): Filter {
  const subjects = [
    ...new Set(
      twitterIds
        .map((id) => id.trim())
        .filter((id) => /^\d+$/.test(id))
        .map((id) => `user:id:${id}`),
    ),
  ]
  if (subjects.length === 0) {
    throw new Error('At least one numeric X user id is required')
  }
  return {
    kinds: [AVATAR_TRUST_KIND, BINDING_STATEMENT_KIND],
    '#i': subjects,
    '#s': [X_TRUST_SCOPE],
    ...(since === undefined ? {} : { since }),
  }
}

/**
 * Ratings about specific X posts. Trust of a post is not a kind.
 */
export function buildXPostSubjectFilter(
  postIds: readonly string[],
  since?: number,
): Filter {
  const subjects = [
    ...new Set(
      postIds
        .map((id) => id.trim())
        .filter((id) => /^\d+$/.test(id))
        .map((id) => `post:id:${id}`),
    ),
  ]
  if (subjects.length === 0) {
    throw new Error('At least one numeric X post id is required')
  }
  return {
    kinds: [RATING_STATEMENT_KIND],
    '#i': subjects,
    '#s': [X_TRUST_SCOPE],
    ...(since === undefined ? {} : { since }),
  }
}

/** Site-only companion filter (`#s=x.com`) for kinds that carry a scope. */
export function buildXScopedTrustFilter(
  base: Omit<Filter, '#s' | 'kinds'> & { kinds?: number[] },
): Filter {
  return {
    ...base,
    kinds: base.kinds ?? [TRUST_STATEMENT_KIND],
    '#s': [X_TRUST_SCOPE],
  }
}

/** Refresh one known replaceable slot when the `d` digest is already known. */
export function buildTrustSlotFilter(author: string, d: string): Filter {
  return {
    kinds: [TRUST_STATEMENT_KIND],
    authors: [author],
    '#d': [d],
  }
}

export function batchXTrustSubjectIds(
  twitterIds: readonly string[],
  batchSize = X_TRUST_SUBJECT_FILTER_BATCH,
): string[][] {
  const unique = [
    ...new Set(
      twitterIds
        .map((id) => id.trim())
        .filter((id) => /^\d+$/.test(id)),
    ),
  ].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
  return batchValues(unique, batchSize)
}

export function batchAuthors(
  authors: readonly string[],
  batchSize = AUTHOR_SYNC_FILTER_BATCH,
): string[][] {
  return batchValues(uniqueHexAuthors(authors), batchSize)
}

export function liveAuthorGroups(authors: readonly string[]): string[][] {
  return batchAuthors(
    authors,
    Math.max(
      AUTHOR_SYNC_FILTER_BATCH,
      Math.ceil(authors.length / LIVE_AUTHOR_GROUPS),
    ),
  )
}

export function xSubjectSyncScope(baseScope: string): string {
  return `${baseScope}:x-subjects`
}

/** Stable per-batch cursor so later `#i` batches cannot steal an earlier cursor. */
export function xSubjectBatchSyncScope(
  baseScope: string,
  twitterIds: readonly string[],
): string {
  const key = batchXTrustSubjectIds(twitterIds, twitterIds.length)[0]?.join(',')
  if (!key) return xSubjectSyncScope(baseScope)
  return `${baseScope}:x-subjects:${key}`
}

export function globalKindSyncScope(baseScope: string, kind: number): string {
  return `${baseScope}:kind:${kind}:global`
}

/** Durable live cursor for heap-frontier subscriptions (one per relay+kind). */
export function frontierKindSyncScope(baseScope: string, kind: number): string {
  return `${baseScope}:kind:${kind}:frontier-live`
}

function uniqueHexAuthors(authors: readonly string[]): string[] {
  return [
    ...new Set(
      authors
        .map((author) => author.trim().toLowerCase())
        .filter((author) => /^[0-9a-f]{64}$/.test(author)),
    ),
  ].sort()
}

function batchValues<T>(values: readonly T[], batchSize: number): T[][] {
  const size = Math.max(1, Math.floor(batchSize))
  const batches: T[][] = []
  for (let index = 0; index < values.length; index += size) {
    batches.push(values.slice(index, index + size) as T[])
  }
  return batches
}
