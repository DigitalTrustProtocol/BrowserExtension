/**
 * Test-only heap driver. Production uses GraphManager.
 */
import { emptyNEventColumns, slotAddressableId } from '../lib/nostr/nip32009'
import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-32009'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-32010'
import { RATING_STATEMENT_KIND } from '../lib/nostr/kind-32014'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import type { IBindingEvent } from './trust/types'
import type { EventRecord } from '../storage/types'
import { normalizeResolveBounds } from './bounds'
import { executeTrustQuery } from './query'
import { stepResolver } from './trust'
import { artifactRatingResolver } from './ratings/ArtifactRatingResolver'
import { Graph } from './trust/Graph'
import type { IResolveStrategy } from './trust/IResolveStrategy'
import type {
  RatingQuery,
  RatingQueryResult,
  ResolveBounds,
  TrustQuery,
  TrustQueryResult,
  TrustSubject,
  TrustValue,
} from './types'
import { WOT_MAX_DEGREE_DEFAULT } from '../shared/wot-max-degree'
import { neighborhoodFromHeap } from './graph'
import type { NeighborhoodOptions, NeighborhoodResult } from './graph'

export function trustRecord(
  eventId: string,
  author: string,
  subject: TrustSubject,
  value: TrustValue,
  options: {
    context?: string
    createdAt?: number
    activeFrom?: number
    activeUntil?: number
    content?: string
    labels?: string[]
    labelHints?: Record<string, string>
  } = {},
): EventRecord {
  const context = options.context ?? ''
  const pubkey = author.toLowerCase()
  const normalized = {
    type: subject.type,
    value: subject.value.toLowerCase(),
  }
  // A `p` subject is Signer trust (32009). An `i` subject is avatar trust (32010).
  const kind = subject.type === 'p' ? TRUST_STATEMENT_KIND : AVATAR_TRUST_KIND
  const d = slotAddressableId(pubkey, normalized, context)
  return {
    ...emptyNEventColumns(),
    id: eventId,
    pubkey,
    created_at: options.createdAt ?? 1,
    kind,
    tags: [],
    content: options.content ?? '',
    sig: '',
    firstSeenAt: 0,
    addressKey: `${kind}:${pubkey}:${d}`,
    d,
    ...(subject.type === 'p'
      ? { p: normalized.value }
      : { i: normalized.value, s: 'x.com' }),
    c: context,
    v: String(value),
    delegated: value === 1,
    ...(options.activeFrom !== undefined ? { x: options.activeFrom } : {}),
    ...(options.activeUntil !== undefined ? { y: options.activeUntil } : {}),
    l: options.labels ?? [],
    ...(options.labelHints !== undefined ? { labelHints: options.labelHints } : {}),
  }
}

export function ratingRecord(
  eventId: string,
  author: string,
  subject: TrustSubject,
  score: number,
  options: {
    context?: string
    labels?: string[]
    labelHints?: Record<string, string>
    content?: string
    createdAt?: number
    activeFrom?: number
    activeUntil?: number
  } = {},
): EventRecord {
  const context = options.context ?? ''
  const pubkey = author.toLowerCase()
  const normalized = {
    type: subject.type,
    value: subject.value.toLowerCase(),
  }
  const d = slotAddressableId(pubkey, normalized, context)
  return {
    ...emptyNEventColumns(),
    id: eventId,
    pubkey,
    created_at: options.createdAt ?? 1,
    kind: RATING_STATEMENT_KIND,
    tags: [],
    content: options.content ?? '',
    sig: '',
    firstSeenAt: 0,
    addressKey: `${RATING_STATEMENT_KIND}:${pubkey}:${d}`,
    d,
    i: normalized.value,
    s: 'x.com',
    c: context,
    score: String(score),
    ...(options.activeFrom !== undefined ? { x: options.activeFrom } : {}),
    ...(options.activeUntil !== undefined ? { y: options.activeUntil } : {}),
    l: options.labels !== undefined ? [...options.labels] : [],
    ...(options.labelHints !== undefined ? { labelHints: options.labelHints } : {}),
  }
}

/** Kind 32011: `author` claims `avatar` is the npub `bound`. Apply with `trustGraph.applyBinding`. */
export function bindingRecord(
  author: string,
  avatar: string,
  bound: string,
  options: { createdAt?: number } = {},
): IBindingEvent {
  const pubkey = author.toLowerCase()
  const i = avatar.toLowerCase()
  return {
    id: `bind-${pubkey}-${i}`,
    pubkey,
    created_at: options.createdAt ?? 1,
    kind: BINDING_STATEMENT_KIND,
    addressKey: `${BINDING_STATEMENT_KIND}:${pubkey}:${i}`,
    i,
    s: 'x.com',
    p: bound.toLowerCase(),
  }
}

export class HeapTrustHarness {
  readonly graph = new Graph()
  graphVersion = 0
  readonly defaultBounds: Readonly<ResolveBounds>
  #resolver: IResolveStrategy = stepResolver

  constructor(
    statements: Iterable<EventRecord> = [],
    defaultBounds: Partial<ResolveBounds> = {},
    resolver: IResolveStrategy = stepResolver,
  ) {
    this.defaultBounds = normalizeResolveBounds({
      maxDepth: WOT_MAX_DEGREE_DEFAULT,
      ...defaultBounds,
    })
    this.#resolver = resolver
    for (const statement of statements) {
      this.graph.applyTrustEvent(statement)
    }
    this.graphVersion += 1
  }

  upsert(statement: EventRecord): boolean {
    const ok = this.graph.applyTrustEvent(statement)
    if (ok) this.graphVersion += 1
    return ok
  }

  rebuild(statements: Iterable<EventRecord>): {
    accepted: number
    graphVersion: number
  } {
    this.graph.clear()
    let accepted = 0
    for (const statement of statements) {
      if (this.graph.applyTrustEvent(statement)) accepted += 1
    }
    this.graphVersion += 1
    return { accepted, graphVersion: this.graphVersion }
  }

  get trustGraph(): Graph {
    return this.graph
  }

  bindIdentity(iSubject: string, pubkey: string): void {
    this.graph.bindIdentity(iSubject, pubkey)
  }

  query(query: TrustQuery): TrustQueryResult {
    return executeTrustQuery(
      this.graph,
      this.#resolver,
      {
        ...query,
        bounds: { ...this.defaultBounds, ...query.bounds },
      },
      this.graphVersion,
    )
  }

  rebuildClaims(claims: Iterable<EventRecord>): void {
    for (const claim of claims) {
      this.graph.applyTrustEvent(claim)
    }
    this.graphVersion += 1
  }

  queryRating(query: RatingQuery): RatingQueryResult {
    return artifactRatingResolver.resolve(
      this.graph,
      this.#resolver,
      query,
      this.graphVersion,
      this.defaultBounds,
    )
  }

  neighborhood(
    centerId: NeighborhoodResult['centerId'],
    options: NeighborhoodOptions = {},
  ): NeighborhoodResult {
    return neighborhoodFromHeap(
      this.graph,
      this.graphVersion,
      centerId,
      options,
    )
  }
}
