/**
 * Dexie → heap load: one `each` stream per table (`nEvents`, `avatars`,
 * `signers`, `posts`). The visitor copies stored columns onto the heap. It
 * does not parse tags, verify signatures, or pick a binding winner.
 * Kind 32009 hops; kind 32014 stored, never hops.
 * Chrome maps and i↔p binds live on the Graph instance.
 */

import { parseHeapIndexId } from '../graph/adapter'
import { normalizeResolveBounds } from '../graph/bounds'
import {
  chromeForNeighborhoodNodes,
  graphIdentities,
  graphPosts,
  graphSigners,
  putIdentityChrome,
  putPostChrome,
  putSignerChrome,
  pubkeyForTwitterId as pubkeyForTwitterIdOnGraph,
  resetGraphChrome,
  twitterIdForPubkey as twitterIdForPubkeyOnGraph,
  verifiedTwitterIdForPubkey,
} from '../graph/chrome'
import { edgeSubject } from '../graph/trust/Edge'
import {
  neighborhoodFromHeap,
  type NeighborhoodOptions,
  type NeighborhoodResult,
} from '../graph/graph'
import {
  executeAvatarKeyQuery,
  executeAvatarSignerQuery,
  executeBindingQuery,
  executeSignerAvatarsQuery,
  executeSignerBindingsQuery,
} from '../graph/binding-query'
import { executeTrustQuery, executeTrustQueryBatch } from '../graph/query'
import { stepResolver } from '../graph/trust'
import type {
  GraphTrustConnectionOptions,
  GraphTrustConnectionPayload,
} from '../graph/trust/Graph'
import { artifactRatingResolver } from '../graph/ratings/ArtifactRatingResolver'
import type {
  RatingQuery,
  RatingQueryResult,
  ResolveBounds,
  BindingQueryResult,
  SignerBindingsQueryResult,
  TrustQuery,
  TrustQueryResult,
} from '../graph/types'
import { withDemoChainNostrConfirmed } from '../identity/x-identity-display'
import { RATING_STATEMENT_KIND } from '../lib/nostr/kind-32014'
import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-32009'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-32010'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import type {
  SignerDisplay,
  XIdentityDisplay,
  XPostDisplay,
} from '../shared/contracts'
import { RATE_INFORMATION_CONTEXT } from '../shared/trust-context'
import { WOT_MAX_DEGREE_DEFAULT } from '../shared/wot-max-degree'
import { DEMO_EVENT_STATE } from '../storage'
import type {
  AvatarRecord,
  EventRecord,
  PostRecord,
  SignerRecord,
} from '../storage/types'
import type { RuntimeContext } from './runtimeContext'

const PUBKEY_HEX = /^[0-9a-f]{64}$/

/** Identity context also walks the general (empty-`c`) bucket. */
const IDENTITY_CONNECTIONS: GraphTrustConnectionOptions = {
  context: RATE_INFORMATION_CONTEXT,
}

function identitySubject(twitterId: string): string {
  return `user:id:${twitterId}`
}

function stripHeapRecord(record: EventRecord): void {
  record.sig = ''
}

export type NeighborhoodPayload = NeighborhoodResult & {
  identities: Record<string, XIdentityDisplay>
  posts: Record<string, XPostDisplay>
}

export class GraphManager {
  readonly #ctx: RuntimeContext
  readonly defaultBounds: Readonly<ResolveBounds>
  graphVersion = 0
  #loaded = false

  constructor(ctx: RuntimeContext) {
    this.#ctx = ctx
    this.defaultBounds = normalizeResolveBounds({
      maxDepth: WOT_MAX_DEGREE_DEFAULT,
    })
  }

  invalidate(): void {
    this.#loaded = false
  }

  clear(): void {
    this.#ctx.graph.clear()
    resetGraphChrome(this.#ctx.graph)
    this.graphVersion += 1
    this.#loaded = true
  }

  async ensureLoaded(): Promise<boolean> {
    if (this.#loaded) return false
    await this.load()
    return true
  }

  /**
   * Alias `user:id` onto a person hex at one heap index (`Graph.bindIdentity`).
   * Operator soft-bind only. An avatar `identityLink` is streamed as data
   * and does not alias the node.
   */
  bindTwitterIdentity(twitterId: string, hex: string): void {
    const pubkey = hex.toLowerCase()
    if (!PUBKEY_HEX.test(pubkey)) return
    this.#ctx.graph.bindIdentity(identitySubject(twitterId), pubkey)
  }

  #throwIfAborted(): void {
    if (this.#ctx.abortController.signal.aborted) {
      throw new DOMException('Graph load aborted', 'AbortError')
    }
  }

  async load(): Promise<void> {
    this.#ctx.graph.clear()
    resetGraphChrome(this.#ctx.graph)

    await this.#ctx.repository.iterateAvatars((row) => {
      this.#throwIfAborted()
      this.putIdentityChrome(row)
    })
    await this.#ctx.repository.iterateSigners((row) => {
      this.#throwIfAborted()
      putSignerChrome(this.#ctx.graph, row)
    })
    await this.#ctx.repository.iteratePosts((row) => {
      this.#throwIfAborted()
      putPostChrome(this.#ctx.graph, row)
    })

    if (this.#ctx.appMode === 'server') {
      this.graphVersion += 1
      this.#loaded = true
      return
    }

    const visit = (record: EventRecord): void => {
      this.#throwIfAborted()
      if (!this.#matchesMode(record)) return
      this.#applyRecordNoBump(record)
    }
    const kinds = [
      TRUST_STATEMENT_KIND,
      AVATAR_TRUST_KIND,
      BINDING_STATEMENT_KIND,
      RATING_STATEMENT_KIND,
    ]
    if (this.#ctx.appMode === 'demo') {
      await this.#ctx.repository.iterateEventsByState(DEMO_EVENT_STATE, visit)
    } else {
      await this.#ctx.repository.iterateEventsByKinds(kinds, visit)
    }

    this.graphVersion += 1
    this.#loaded = true
  }

  /** Avatar chrome and `identityLink` as data. Does not choose a signer. */
  putIdentityChrome(row: AvatarRecord): void {
    putIdentityChrome(this.#ctx.graph, row)
    this.#ctx.graph.setIdentityLink(
      identitySubject(row.twitterId),
      row.identityLink,
    )
    this.#applyDemoChainConfirmation(row.twitterId)
  }

  putPostChrome(row: PostRecord): void {
    putPostChrome(this.#ctx.graph, row)
  }

  putSignerChrome(row: SignerRecord): void {
    putSignerChrome(this.#ctx.graph, row)
  }

  removeSignerChrome(pubkey: string): void {
    graphSigners(this.#ctx.graph).delete(pubkey.toLowerCase())
  }

  identityDisplay(twitterId: string): XIdentityDisplay | undefined {
    return graphIdentities(this.#ctx.graph).get(twitterId)
  }

  signerDisplay(pubkey: string): SignerDisplay | undefined {
    return graphSigners(this.#ctx.graph).get(pubkey.toLowerCase())
  }

  /** Check mark for the demo spine only. Other rows stay as stored. */
  #applyDemoChainConfirmation(twitterId: string): void {
    const display = graphIdentities(this.#ctx.graph).get(twitterId)
    if (!display) return
    const next = withDemoChainNostrConfirmed(
      display,
      this.#ctx.appMode === 'demo',
    )
    if (next !== display) {
      graphIdentities(this.#ctx.graph).set(twitterId, next)
    }
  }

  postDisplay(postId: string): XPostDisplay | undefined {
    return graphPosts(this.#ctx.graph).get(postId)
  }

  twitterIdForPubkey(hex: string): string | undefined {
    return twitterIdForPubkeyOnGraph(this.#ctx.graph, hex)
  }

  /** Both sides name each other. Safe to show the X user as the author. */
  pubkeyForTwitterId(twitterId: string): string | undefined {
    return pubkeyForTwitterIdOnGraph(this.#ctx.graph, twitterId)
  }

  incomingUserRecords(keys: {
    twitterId?: string
    pubkeyHexes: ReadonlySet<string>
  }): EventRecord[] {
    const ids = new Set<string>()
    if (keys.twitterId) {
      ids.add(identitySubject(keys.twitterId))
      const bound = this.pubkeyForTwitterId(keys.twitterId)
      if (bound) ids.add(bound)
    }
    for (const hex of keys.pubkeyHexes) ids.add(hex.toLowerCase())
    return [
      ...this.#trustRecordsFrom(ids, 'in', IDENTITY_CONNECTIONS),
      ...this.#trustRecordsFrom(ids, 'in', {
        kind: AVATAR_TRUST_KIND,
        context: RATE_INFORMATION_CONTEXT,
      }),
    ]
  }

  outgoingUserRecords(authorPubkeys: ReadonlySet<string>): EventRecord[] {
    const ids = new Set<string>()
    for (const hex of authorPubkeys) ids.add(hex.toLowerCase())
    return [
      ...this.#trustRecordsFrom(ids, 'out', IDENTITY_CONNECTIONS),
      ...this.#trustRecordsFrom(ids, 'out', {
        kind: AVATAR_TRUST_KIND,
        context: RATE_INFORMATION_CONTEXT,
      }),
    ]
  }

  /**
   * Stored winners whose own subject is one of these ids (`post:id:*`,
   * `user:id:*`, pubkeys): kind 32009 in the identity and general contexts
   * plus kind 32014 ratings, including inactive (expired / not yet active)
   * edges because they still occupy storage. A bound `user:id` shares one
   * heap node with its pubkey, so edges aimed at the other alias are dropped;
   * the result is safe to treat as data about exactly these subjects.
   */
  incomingRecords(subjectIds: Iterable<string>): EventRecord[] {
    const ids = new Set<string>()
    for (const id of subjectIds) ids.add(id.toLowerCase())
    const trust = this.#trustRecordsFrom(ids, 'in', {
      ...IDENTITY_CONNECTIONS,
      includeInactive: true,
    })
    const avatars = this.#trustRecordsFrom(ids, 'in', {
      kind: AVATAR_TRUST_KIND,
      context: RATE_INFORMATION_CONTEXT,
      includeInactive: true,
    })
    const ratings = this.#trustRecordsFrom(ids, 'in', {
      kind: RATING_STATEMENT_KIND,
      includeInactive: true,
    })
    return [...trust, ...avatars, ...ratings].filter((record) => {
      const subject = edgeSubject(record)?.id
      return subject !== undefined && ids.has(subject.toLowerCase())
    })
  }

  /**
   * Apply one stored 32009/32014 winner into the live heap. No Dexie rescan.
   * Tombstones (empty `v` / empty `score`) unapply the previous slot.
   */
  applyRecord(record: EventRecord): boolean {
    if (!this.#loaded) return false
    if (!this.#matchesMode(record)) return false
    const changed = this.#applyRecordNoBump(record)
    if (changed) this.graphVersion += 1
    return changed
  }

  /** Drop a stored winner from the live heap (outbox delete / wipe of one row). */
  removeRecord(record: EventRecord): boolean {
    if (!this.#loaded) return false
    const changed = this.#removeRecordNoBump(record)
    if (changed) this.graphVersion += 1
    return changed
  }

  #matchesMode(record: EventRecord): boolean {
    if (this.#ctx.appMode === 'server') return false
    const demo = this.#ctx.appMode === 'demo'
    if (demo) return record.state === DEMO_EVENT_STATE
    return record.state !== DEMO_EVENT_STATE
  }

  #applyRecordNoBump(record: EventRecord): boolean {
    if (record.kind === BINDING_STATEMENT_KIND) {
      stripHeapRecord(record)
      return this.#ctx.graph.applyBinding(record)
    }
    if (
      record.kind !== TRUST_STATEMENT_KIND &&
      record.kind !== AVATAR_TRUST_KIND &&
      record.kind !== RATING_STATEMENT_KIND
    ) {
      return false
    }
    stripHeapRecord(record)
    return this.#ctx.graph.applyTrustEvent(record)
  }

  #removeRecordNoBump(record: EventRecord): boolean {
    if (record.kind === BINDING_STATEMENT_KIND) {
      return this.#ctx.graph.removeBinding(record)
    }
    if (
      record.kind !== TRUST_STATEMENT_KIND &&
      record.kind !== AVATAR_TRUST_KIND &&
      record.kind !== RATING_STATEMENT_KIND
    ) {
      return false
    }
    return this.#removeTrustSlot(record)
  }

  #removeTrustSlot(record: EventRecord): boolean {
    if (!record.addressKey) return false
    return this.#ctx.graph.removeTrustEvent(record)
  }

  query(query: TrustQuery): TrustQueryResult {
    return executeTrustQuery(
      this.#ctx.graph,
      stepResolver,
      {
        ...query,
        bounds: { ...this.defaultBounds, ...query.bounds },
      },
      this.graphVersion,
    )
  }

  /**
   * Avatar walk, then the claims that same resolve stored.
   * `operatorPubkey` selects the operator's kind 32011 (Yours).
   */
  queryBinding(query: TrustQuery, operatorPubkey: string): BindingQueryResult {
    return executeBindingQuery(
      this.#ctx.graph,
      stepResolver,
      {
        ...query,
        bounds: { ...this.defaultBounds, ...query.bounds },
      },
      this.graphVersion,
      operatorPubkey,
    )
  }

  /**
   * Signer panel Bindings: avatars whose resolution is this pubkey. Walks
   * only when a kind 32011 names it. Not timed and not memoized.
   */
  querySignerBindings(query: TrustQuery): SignerBindingsQueryResult {
    return executeSignerBindingsQuery(this.#ctx.graph, stepResolver, {
      ...query,
      bounds: { ...this.defaultBounds, ...query.bounds },
    })
  }

  /**
   * X users shown in place of these keys, strongest first. Without a viewer
   * there is no network to ask, so only verified pairs count.
   */
  signerAvatars(
    query: TrustQuery | undefined,
    pubkeys: Iterable<string>,
  ): Map<string, string[]> {
    if (query) {
      return executeSignerAvatarsQuery(
        this.#ctx.graph,
        stepResolver,
        { ...query, bounds: { ...this.defaultBounds, ...query.bounds } },
        pubkeys,
      )
    }
    const verified = new Map<string, string[]>()
    for (const pubkey of pubkeys) {
      const twitterId = verifiedTwitterIdForPubkey(this.#ctx.graph, pubkey)
      if (twitterId) {
        verified.set(pubkey.toLowerCase(), [identitySubject(twitterId)])
      }
    }
    return verified
  }

  /** The key behind an X user, by the same rule as `signerAvatars`. */
  avatarSigner(
    query: TrustQuery | undefined,
    twitterId: string,
  ): string | undefined {
    const avatar = identitySubject(twitterId)
    if (query) {
      return executeAvatarSignerQuery(
        this.#ctx.graph,
        stepResolver,
        { ...query, bounds: { ...this.defaultBounds, ...query.bounds } },
        avatar,
      )
    }
    const linked = this.#ctx.graph.identityLinks.get(avatar)
    return linked && this.#ctx.graph.authorBindsAvatar(linked, avatar)
      ? linked
      : undefined
  }

  /**
   * The key that a statement about this avatar is written to: the one the
   * trust walk goes to. Undefined means the avatar has no key.
   */
  avatarKey(query: TrustQuery, avatar: string): string | undefined {
    return executeAvatarKeyQuery(
      this.#ctx.graph,
      stepResolver,
      { ...query, bounds: { ...this.defaultBounds, ...query.bounds } },
      avatar,
    )
  }

  /** Every pubkey node in the heap. */
  signerPubkeys(): string[] {
    const pubkeys: string[] = []
    for (const node of this.#ctx.graph.nodesList) {
      if (node?.type !== 'p') continue
      const pubkey = node.id.toLowerCase()
      if (PUBKEY_HEX.test(pubkey)) pubkeys.push(pubkey)
    }
    return pubkeys
  }

  /**
   * Signer nodes no X user stands in for. `hidden` is the keys that have one.
   * Kind 0 chrome comes from the signer cache. No invented twitter id.
   */
  unboundSigners(hidden: { has(pubkey: string): boolean }): Array<{
    pubkey: string
    name?: string
    picture?: string
    banner?: string
  }> {
    const rows: Array<{
      pubkey: string
      name?: string
      picture?: string
      banner?: string
    }> = []
    for (const pubkey of this.signerPubkeys()) {
      if (hidden.has(pubkey)) continue
      const chrome = graphSigners(this.#ctx.graph).get(pubkey)
      const name = chrome?.displayName?.trim() || chrome?.name?.trim()
      rows.push({
        pubkey,
        ...(name ? { name } : {}),
        ...(chrome?.picture ? { picture: chrome.picture } : {}),
        ...(chrome?.banner ? { banner: chrome.banner } : {}),
      })
    }
    rows.sort((a, b) => (a.name ?? a.pubkey).localeCompare(b.name ?? b.pubkey))
    return rows
  }

  queryBatch(queries: readonly TrustQuery[]): TrustQueryResult[] {
    return executeTrustQueryBatch(
      this.#ctx.graph,
      stepResolver,
      queries.map((query) => ({
        ...query,
        bounds: { ...this.defaultBounds, ...query.bounds },
      })),
      this.graphVersion,
    )
  }

  queryRating(query: RatingQuery): RatingQueryResult {
    return artifactRatingResolver.resolve(
      this.#ctx.graph,
      stepResolver,
      query,
      this.graphVersion,
      this.defaultBounds,
    )
  }

  queryRatingBatch(queries: readonly RatingQuery[]): RatingQueryResult[] {
    return artifactRatingResolver.resolveMany(
      this.#ctx.graph,
      stepResolver,
      queries,
      this.graphVersion,
      this.defaultBounds,
    )
  }

  neighborhood(
    centerId: NeighborhoodResult['centerId'],
    options: NeighborhoodOptions = {},
  ): NeighborhoodPayload {
    const outboundPubkeys = [...(options.outboundPubkeys ?? [])]
    const centerIndex =
      typeof centerId === 'number' ? centerId : parseHeapIndexId(centerId)
    if (centerIndex !== undefined) {
      const centerNode = this.#ctx.graph.nodesList[centerIndex]
      if (centerNode?.type === 'i') {
        const bound = this.#ctx.graph.iToP.get(centerNode.id)
        if (bound) outboundPubkeys.push(bound)
      }
    }
    const result = neighborhoodFromHeap(
      this.#ctx.graph,
      this.graphVersion,
      centerId,
      outboundPubkeys.length > 0
        ? { ...options, outboundPubkeys }
        : options,
    )
    const chrome = chromeForNeighborhoodNodes(this.#ctx.graph, result.nodes)
    return {
      ...result,
      identities: chrome.identities,
      posts: chrome.posts,
    }
  }

  /**
   * Live heap 32009 edges. Protocol `subject` is unchanged even when adjacency
   * sits on a pubkey node. Heap records may have `sig` stripped; scope checks
   * must use repository reads.
   */
  listStatements(): EventRecord[] {
    const out: EventRecord[] = []
    for (const edge of this.#ctx.graph.edgesList) {
      if (!edge || edge.kind !== TRUST_STATEMENT_KIND) continue
      out.push(edge)
    }
    return out
  }

  listClaims(): EventRecord[] {
    const out: EventRecord[] = []
    for (const edge of this.#ctx.graph.edgesList) {
      if (!edge || edge.kind !== RATING_STATEMENT_KIND) continue
      out.push(edge)
    }
    return out
  }

  #recordForConnection(
    conn: GraphTrustConnectionPayload,
  ): EventRecord | undefined {
    const index = this.#ctx.graph.edgesIndex.get(conn.edge.addressKey)
    if (index === undefined) return undefined
    return this.#ctx.graph.edgesList[index] ?? undefined
  }

  /**
   * Positive, active, heap-resolved pubkey hops from these authors, including
   * verified `user:id` aliases bound onto a pubkey node.
   */
  positiveChildren(
    authors: readonly string[],
    nowSeconds: number,
  ): string[] {
    const out = new Set<string>()
    const opts = {
      context: RATE_INFORMATION_CONTEXT,
      value: 1 as const,
      includeInactive: false,
      now: nowSeconds,
    }
    for (const author of authors) {
      const hex = author.trim().toLowerCase()
      if (!PUBKEY_HEX.test(hex)) continue
      for (const conn of this.#ctx.graph.out(hex, opts)) {
        if (conn.subjectType === 'p' && PUBKEY_HEX.test(conn.subject)) {
          out.add(conn.subject.toLowerCase())
          continue
        }
        if (conn.subjectType !== 'i') continue
        const bound = this.#ctx.graph.iToP.get(conn.subject.toLowerCase())
        if (bound && PUBKEY_HEX.test(bound)) out.add(bound)
      }
    }
    return [...out].sort()
  }

  authorsFromRoots(
    roots: readonly string[],
    nowSeconds: number,
    limits: {
      maxDepth: number
      maxAuthorsPerLevel: number
      maxTotalAuthors: number
    },
  ): { authors: string[]; reasons: string[] } {
    return this.positiveAuthorFrontier(roots, limits, nowSeconds)
  }

  positiveAuthorFrontier(
    roots: readonly string[],
    limits: {
      maxDepth: number
      maxAuthorsPerLevel: number
      maxTotalAuthors: number
    },
    nowSeconds = Math.floor(Date.now() / 1_000),
  ): { authors: string[]; reasons: string[] } {
    const reasons = new Set<string>()
    let current = [
      ...new Set(
        roots
          .map((root) => root.trim().toLowerCase())
          .filter((root) => PUBKEY_HEX.test(root)),
      ),
    ].sort()
    if (current.length > limits.maxAuthorsPerLevel) {
      current = current.slice(0, limits.maxAuthorsPerLevel)
      reasons.add('maxAuthorsPerLevel')
    }
    if (current.length > limits.maxTotalAuthors) {
      current = current.slice(0, limits.maxTotalAuthors)
      reasons.add('maxTotalAuthors')
    }
    const discovered = new Set(current)
    for (let depth = 0; depth <= limits.maxDepth; depth += 1) {
      const children = this.positiveChildren(current, nowSeconds).filter(
        (pubkey) => !discovered.has(pubkey),
      )
      if (depth === limits.maxDepth) {
        if (children.length > 0) reasons.add('maxDepth')
        break
      }
      let next = children
      if (next.length > limits.maxAuthorsPerLevel) {
        next = next.slice(0, limits.maxAuthorsPerLevel)
        reasons.add('maxAuthorsPerLevel')
      }
      const remaining = limits.maxTotalAuthors - discovered.size
      if (next.length > remaining) {
        next = next.slice(0, Math.max(0, remaining))
        reasons.add('maxTotalAuthors')
      }
      for (const pubkey of next) discovered.add(pubkey)
      current = next
      if (current.length === 0) break
    }
    return { authors: [...discovered], reasons: [...reasons] }
  }

  /**
   * Every author the roots reach through positive trust within `maxDepth`
   * hops, roots included. The sync frontier walk with its fan-out caps lifted.
   */
  reachableAuthors(
    roots: readonly string[],
    maxDepth: number,
    nowSeconds = Math.floor(Date.now() / 1_000),
  ): Set<string> {
    const { authors } = this.positiveAuthorFrontier(
      roots,
      {
        maxDepth,
        maxAuthorsPerLevel: Number.POSITIVE_INFINITY,
        maxTotalAuthors: Number.POSITIVE_INFINITY,
      },
      nowSeconds,
    )
    return new Set(authors)
  }

  /**
   * Up to `count` stored winners (kinds 32009 / 32014) from heap edge slot
   * `start`. `next` is the slot to resume from; `done` when the list ends.
   * Lets long scans run in slices without copying the whole edge list.
   */
  storedRecordsFrom(
    start: number,
    count: number,
  ): { records: EventRecord[]; next: number; done: boolean } {
    const edges = this.#ctx.graph.edgesList
    const records: EventRecord[] = []
    let index = Math.max(0, start)
    const end = Math.min(edges.length, index + count)
    for (; index < end; index += 1) {
      const edge = edges[index]
      if (edge) records.push(edge)
    }
    return { records, next: index, done: index >= edges.length }
  }

  referencedTwitterIds(): string[] {
    const ids = new Set<string>()
    for (const iKey of this.#ctx.graph.iToP.keys()) {
      const match = /^user:id:(\d+)$/.exec(iKey)
      if (match?.[1]) ids.add(match[1])
    }
    for (const twitterId of graphIdentities(this.#ctx.graph).keys()) {
      if (/^\d+$/.test(twitterId)) ids.add(twitterId)
    }
    return [...ids]
  }

  #trustRecordsFrom(
    ids: ReadonlySet<string>,
    direction: 'in' | 'out',
    opts: GraphTrustConnectionOptions,
  ): EventRecord[] {
    const seen = new Set<string>()
    const records: EventRecord[] = []
    for (const id of ids) {
      const connections =
        direction === 'in'
          ? this.#ctx.graph.in(id, opts)
          : this.#ctx.graph.out(id, opts)
      for (const conn of connections) {
        const record = this.#recordForConnection(conn)
        if (!record || seen.has(record.id)) continue
        seen.add(record.id)
        records.push(record)
      }
    }
    return records
  }
}
