import type { Event, Filter } from 'nostr-tools'
import {
  isXAccountStatement,
  isXRatingStatement,
} from '../shared/x-identity'
import { RATING_STATEMENT_KIND } from '../lib/nostr/kind-37914'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-37911'
import { RELAY_LIST_KIND } from '../lib/nostr/kind-10002'
import { planAuthorRelays } from './author-relays'
import { TRUST_STATEMENT_KIND } from './graph'
import {
  NETWORK_CLAIMS_DEFAULT,
  NETWORK_PEOPLE_DEFAULT,
} from '../shared/network-size'
import { NEWEST_PER_KIND } from '../shared/signer-volume'
import {
  AUTHOR_SYNC_FILTER_BATCH,
  batchAuthors,
  batchXTrustSubjectIds,
  buildAuthorsRatingSyncFilter,
  buildAuthorsRelayListSyncFilter,
  buildAuthorsScopedKindSyncFilter,
  buildAuthorsTrustSyncFilter,
  buildXAccountTrustDiscoveryFilter,
  buildXPostSubjectFilter,
  SAME_SECOND_PAGE_SIZE,
  SMALLEST_RELAY_PAGE,
  SYNC_PAGE_SIZE,
  xSubjectBatchSyncScope,
} from './filters'
import {
  assertRetryPolicy,
  DEFAULT_RETRY_POLICY,
  retryDelayMs,
} from './retry'
import { awaitedKeys, type TrustNetworkLimit, type TrustNetworkLimits } from './trust-network'
import {
  systemClock,
  type Clock,
  type EventIngestResult,
  type GraphFrontierReader,
  type RelayEventRepository,
  type RelayProvenance,
  type RelayQueryClient,
  type RelaySubscribeClient,
  type RetryNotice,
  type RetryPolicy,
  type SyncCursor,
  type SyncCursorRepository,
} from './types'

const HEX_64 = /^[0-9a-f]{64}$/
const DAY_MS = 24 * 60 * 60 * 1_000
/** X accounts are asked for in full once a day, people once a week. */
const X_REFRESH_INTERVAL_MS = DAY_MS
const AUTHOR_REFRESH_INTERVAL_MS = 7 * DAY_MS
/**
 * After a complete answer only what is newer is asked for. A claim may reach a
 * relay later than its own date says; up to this much later it is still found.
 */
const LATE_ARRIVAL_SECONDS = 2 * 24 * 60 * 60
/** Stops a relay that never comes to an end. Budgets end a normal query. */
const MAX_PAGES = 1_000
/** Events of one kind taken from one relay that only another person listed. */
const MAX_AUTHOR_RELAY_EVENTS = 1_000
const MAX_AUTHOR_RELAY_EVENTS_EACH = 50
/** More for someone whose claims the user wants to keep in full. */
const MAX_AUTHOR_RELAY_EVENTS_KEEP_ALL = 20_000
/** A stranger's relay gets one try. The next run asks again. */
const AUTHOR_RELAY_RETRY: RetryPolicy = {
  ...DEFAULT_RETRY_POLICY,
  maxAttempts: 1,
}

type AuthorSyncKind =
  | 'trust'
  | 'avatar'
  | 'binding'
  | 'rating'
  | 'relayList'

const EVENT_KIND: Readonly<Record<AuthorSyncKind, number>> = {
  trust: TRUST_STATEMENT_KIND,
  avatar: AVATAR_TRUST_KIND,
  binding: BINDING_STATEMENT_KIND,
  rating: RATING_STATEMENT_KIND,
  relayList: RELAY_LIST_KIND,
}

export interface GraphSyncLimits extends TrustNetworkLimits {
  /** Independent budget for `#i=user:id` discovery. */
  maxDiscoveryEvents?: number
}

export const DEFAULT_GRAPH_SYNC_LIMITS: GraphSyncLimits = {
  maxDepth: 2,
  maxTotalAuthors: NETWORK_PEOPLE_DEFAULT,
  maxEvents: NETWORK_CLAIMS_DEFAULT,
  maxDiscoveryEvents: 400,
}

export interface RelaySynchronizerDependencies {
  client: RelayQueryClient & Pick<RelaySubscribeClient, 'releaseRelay'>
  cursors: SyncCursorRepository
  events: RelayEventRepository
  frontier: GraphFrontierReader
  onProvenance?: (observation: RelayProvenance) => void | Promise<void>
  onRetry?: (notice: RetryNotice) => void | Promise<void>
  clock?: Clock
  random?: () => number
}

export interface SynchronizeOptions {
  relayUrls: readonly string[]
  rootPubkeys: readonly string[]
  scope: string
  overlapSeconds: number
  /** Accounts the user is looking at. */
  xUserIds?: readonly string[]
  limits?: GraphSyncLimits
  /** People whose claims were read before and are now followed live. */
  alreadyPulled?: ReadonlySet<string>
  /** People whose claims are read without a limit per kind. */
  keepAllAuthors?: ReadonlySet<string>
  /** After each group of people that brought something new. */
  onProgress?: () => void
  retryPolicy?: RetryPolicy
  signal?: AbortSignal
}

export interface RelayQueryOutcome {
  relayUrl: string
  author: string
  scope: string
  attempts: number
  completed: boolean
  error?: string
  /** The relay gave no complete answer in any attempt. */
  unanswered?: boolean
  /** The network is as large as the user allows. Nothing went wrong. */
  networkFull?: boolean
}

export interface AuthorSourcesResult {
  eventsStored: number
  /** Relay list queries on the user's own relays. */
  queries: RelayQueryOutcome[]
  /** Queries on relays that only the authors listed. They may well be offline. */
  authorRelayQueries: RelayQueryOutcome[]
}

export type SyncTruncationReason = TrustNetworkLimit | 'maxDiscoveryEvents'

export interface SynchronizeResult {
  authors: string[]
  eventsProcessed: number
  eventsStored: number
  duplicates: number
  rejected: number
  queries: RelayQueryOutcome[]
  /** Relays only the authors listed. A failure here does not make the run partial. */
  authorRelayQueries?: RelayQueryOutcome[]
  truncated: boolean
  truncationReasons: SyncTruncationReason[]
  complete: boolean
}

class EventLimitReachedError extends Error {
  constructor(message = 'Relay synchronization reached maxEvents') {
    super(message)
    this.name = 'EventLimitReachedError'
  }
}

class DiscoveryEventLimitReachedError extends Error {
  constructor() {
    super('Relay synchronization reached maxDiscoveryEvents')
    this.name = 'DiscoveryEventLimitReachedError'
  }
}

function assertLimits(limits: GraphSyncLimits): void {
  if (
    !Number.isInteger(limits.maxDepth) ||
    limits.maxDepth < 0 ||
    !Number.isInteger(limits.maxTotalAuthors) ||
    limits.maxTotalAuthors < 1 ||
    !Number.isInteger(limits.maxEvents) ||
    limits.maxEvents < 1 ||
    (limits.maxDiscoveryEvents !== undefined &&
      (!Number.isInteger(limits.maxDiscoveryEvents) ||
        limits.maxDiscoveryEvents < 1))
  ) {
    throw new Error('Invalid graph synchronization limits')
  }
}

/** Claims that may still be stored. Shared by the questions about one group. */
interface ClaimRoom {
  left: number
}

interface AuthorCursor {
  author: string
  scope: string
  previous: SyncCursor | undefined
  /** Undefined reads everything. */
  since: number | undefined
}

function lastSeenSince(
  cursor: SyncCursor,
  overlapSeconds: number,
  nowSeconds: number,
): number {
  return Math.max(
    0,
    Math.min(cursor.lastSeenCreatedAt, nowSeconds) - overlapSeconds,
  )
}

/**
 * From when to ask for one person's claims. The last complete answer counts,
 * not only their last claim: one question covers many people, and the one who
 * has been quiet longest would make it reach back that far for everybody.
 */
export function authorSince(
  cursor: SyncCursor,
  overlapSeconds: number,
  nowSeconds: number,
): number {
  return Math.max(
    lastSeenSince(cursor, overlapSeconds, nowSeconds),
    Math.floor(cursor.lastEoseAt / 1_000) - LATE_ARRIVAL_SECONDS,
  )
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)]
}

/** Post ratings are `s=x.com`. Kind 37909 is not a post statement. */
function isEligibleXPostStatement(event: Event): boolean {
  return event.kind === RATING_STATEMENT_KIND && isXRatingStatement(event.tags)
}

function buildAuthorKindFilter(
  kind: AuthorSyncKind,
  authors: readonly string[],
  since?: number,
  until?: number,
): Filter {
  switch (kind) {
    case 'trust':
      return buildAuthorsTrustSyncFilter(authors, since, until)
    case 'avatar':
      return buildAuthorsScopedKindSyncFilter(AVATAR_TRUST_KIND, authors, since, until)
    case 'binding':
      return buildAuthorsScopedKindSyncFilter(BINDING_STATEMENT_KIND, authors, since, until)
    case 'rating':
      return buildAuthorsRatingSyncFilter(authors, since, until)
    case 'relayList':
      return buildAuthorsRelayListSyncFilter(authors, since, until)
  }
}

export function authorSyncScope(scope: string, author: string): string {
  return `${scope}:kind:${TRUST_STATEMENT_KIND}:author:${author}`
}

export function authorRatingSyncScope(scope: string, author: string): string {
  return `${scope}:kind:${RATING_STATEMENT_KIND}:author:${author}`
}

export class RelaySynchronizer {
  private readonly dependencies: RelaySynchronizerDependencies
  private readonly clock: Clock
  private readonly random: () => number

  constructor(dependencies: RelaySynchronizerDependencies) {
    this.dependencies = dependencies
    this.clock = dependencies.clock ?? systemClock
    this.random = dependencies.random ?? Math.random
  }

  async synchronize(options: SynchronizeOptions): Promise<SynchronizeResult> {
    const limits: GraphSyncLimits = {
      ...DEFAULT_GRAPH_SYNC_LIMITS,
      ...options.limits,
    }
    const retryPolicy = options.retryPolicy ?? DEFAULT_RETRY_POLICY
    assertLimits(limits)
    assertRetryPolicy(retryPolicy)
    if (!options.scope) {
      throw new Error('Synchronization scope is required')
    }
    if (
      !Number.isFinite(options.overlapSeconds) ||
      options.overlapSeconds < 0
    ) {
      throw new Error('overlapSeconds must be non-negative')
    }

    const relayUrls = unique(options.relayUrls.filter(Boolean))
    const requestedRoots = unique(options.rootPubkeys)
    for (const pubkey of requestedRoots) {
      if (!HEX_64.test(pubkey)) {
        throw new Error(`Invalid root pubkey: ${pubkey}`)
      }
    }

    const reasons = new Set<SyncTruncationReason>()
    const nowSeconds = Math.floor(this.clock.now() / 1_000)
    const discoverySeenOutcomes = new Map<string, EventIngestResult>()
    const queries: RelayQueryOutcome[] = []
    let eventsProcessed = 0
    let eventsStored = 0
    let duplicates = 0
    let rejected = 0
    const counters = {
      onStored: () => {
        eventsStored += 1
      },
      onDuplicate: () => {
        duplicates += 1
      },
      onRejected: () => {
        rejected += 1
      },
    }
    const maxDiscoveryEvents =
      limits.maxDiscoveryEvents ??
      DEFAULT_GRAPH_SYNC_LIMITS.maxDiscoveryEvents ??
      400
    // A relay that does not answer is left alone until the next run. Asking it
    // again for every group of people would hold up the relays that do.
    const silent = new Set<string>()
    const note = (outcome: RelayQueryOutcome) => {
      queries.push(outcome)
      if (outcome.unanswered) silent.add(outcome.relayUrl)
    }

    /*
     * Nearest first: every claim of the people at one distance is read before
     * anyone farther away. What they say decides who comes next, so the network
     * is walked again after each group.
     */
    const walk = () =>
      this.dependencies.frontier.trustNetwork(
        requestedRoots,
        limits,
        nowSeconds,
      )
    const pulled = new Set(options.alreadyPulled)
    const authors: string[] = []
    let network = walk()
    const readNetwork = async () => {
      while (!options.signal?.aborted) {
        const distance = network.levels.findIndex((level) =>
          level.some((author) => !pulled.has(author)),
        )
        if (distance < 0) break
        const group = network.levels[distance]!
          .filter((author) => !pulled.has(author))
          .slice(0, AUTHOR_SYNC_FILTER_BATCH)
        for (const author of group) pulled.add(author)
        authors.push(...group)

        const storedBefore = eventsStored
        const seenOutcomes = new Map<string, EventIngestResult>()
        // Room for what these people may add. The walk leaves out people once the
        // limit is reached; this stops a flood within one group. Those already in
        // the network keep some room for what they say next.
        const room = {
          left:
            distance <= 1
              ? Number.POSITIVE_INFINITY
              : Math.max(
                  limits.maxEvents - network.claims,
                  Math.ceil(limits.maxEvents / 10),
                ),
        }
        for (const kind of ['trust', 'avatar', 'binding', 'rating'] as const) {
          const authorCounts = new Map<string, number>()
          for (const relayUrl of relayUrls) {
            if (silent.has(relayUrl)) continue
            const outcomes = await this.syncAuthorsFromRelay({
              relayUrl,
              authors: group,
              kind,
              baseScope: options.scope,
              overlapSeconds: options.overlapSeconds,
              retryPolicy,
              signal: options.signal,
              seenOutcomes,
              maxEvents: Number.POSITIVE_INFINITY,
              room,
              capFor: (author) =>
                distance === 0 || options.keepAllAuthors?.has(author)
                  ? Number.POSITIVE_INFINITY
                  : NEWEST_PER_KIND,
              authorCounts,
              ...counters,
            })
            outcomes.forEach(note)
          }
        }
        eventsProcessed += seenOutcomes.size
        if (eventsStored > storedBefore) options.onProgress?.()
        network = walk()
      }
    }

    /*
     * The bio of a trusted account names a key. Ask that key whether it claims
     * the account: only then is it the same person. Asking the key and not
     * everybody keeps out what strangers say about the account. The people one
     * step beyond the network are asked the same, and nothing else.
     */
    const askedToConfirm = new Set<string>()
    const askUnconfirmed = async (): Promise<boolean> => {
      const keys = awaitedKeys(network).filter(
        (key) => HEX_64.test(key) && !pulled.has(key) && !askedToConfirm.has(key),
      )
      if (keys.length === 0) return false
      for (const batch of batchAuthors(keys, AUTHOR_SYNC_FILTER_BATCH)) {
        const seenOutcomes = new Map<string, EventIngestResult>()
        const authorCounts = new Map<string, number>()
        for (const key of batch) askedToConfirm.add(key)
        for (const relayUrl of relayUrls) {
          if (silent.has(relayUrl) || options.signal?.aborted) continue
          const outcomes = await this.syncAuthorsFromRelay({
            relayUrl,
            authors: batch,
            kind: 'binding',
            baseScope: options.scope,
            overlapSeconds: options.overlapSeconds,
            retryPolicy,
            signal: options.signal,
            seenOutcomes,
            maxEvents: Number.POSITIVE_INFINITY,
            capFor: () => NEWEST_PER_KIND,
            authorCounts,
            ...counters,
          })
          outcomes.forEach(note)
        }
        eventsProcessed += seenOutcomes.size
      }
      network = walk()
      return true
    }

    /** What anybody says about the accounts the user is looking at. */
    const askAboutScreen = async (): Promise<void> => {
      for (const relayUrl of relayUrls) {
        if (silent.has(relayUrl)) continue
        for (const batch of batchXTrustSubjectIds(options.xUserIds ?? [])) {
          const outcome = await this.syncXSubjectsFromRelay({
            relayUrl,
            twitterIds: batch,
            baseScope: options.scope,
            overlapSeconds: options.overlapSeconds,
            retryPolicy,
            signal: options.signal,
            seenOutcomes: discoverySeenOutcomes,
            maxEvents: maxDiscoveryEvents,
            ...counters,
          })
          note(outcome)
          if (outcome.unanswered) break
          if (
            outcome.error === 'Relay synchronization reached maxDiscoveryEvents'
          ) {
            reasons.add('maxDiscoveryEvents')
            return
          }
        }
      }
    }

    /*
     * The network is unsettled until a round brings nobody new. People reveal
     * people, and a claim about a key turns a trusted account into one more.
     */
    const authorRelayQueries: RelayQueryOutcome[] = []
    let screenAsked = false
    let sourced = 0
    while (!options.signal?.aborted) {
      await readNetwork()
      if (await askUnconfirmed()) continue
      if (!screenAsked) {
        screenAsked = true
        await askAboutScreen()
        network = walk()
        continue
      }
      // Last, because these are relays the user did not choose.
      if (sourced === authors.length) break
      const sources = await this.syncAuthorSources({
        authors: authors.slice(sourced),
        relayUrls: relayUrls.filter((relayUrl) => !silent.has(relayUrl)),
        ownRelayUrls: relayUrls,
        keepAllAuthors: options.keepAllAuthors,
        scope: options.scope,
        overlapSeconds: options.overlapSeconds,
        retryPolicy,
        signal: options.signal,
      })
      sourced = authors.length
      eventsStored += sources.eventsStored
      queries.push(...sources.queries)
      authorRelayQueries.push(...sources.authorRelayQueries)
      network = walk()
    }
    for (const reason of network.reasons) reasons.add(reason)

    return {
      authors,
      eventsProcessed: eventsProcessed + discoverySeenOutcomes.size,
      eventsStored,
      duplicates,
      rejected,
      queries,
      authorRelayQueries,
      truncated: reasons.size > 0,
      truncationReasons: [...reasons],
      complete: queries.every((query) => query.completed || query.networkFull),
    }
  }

  /**
   * What the frontier authors publish where the user does not look:
   * docs/NIP-37909.md § Finding statements. Relay lists come from the user's
   * own relays. An author who writes to none of those is read from the relays
   * on their own list, a bounded number of them.
   */
  async syncAuthorSources(options: {
    authors: readonly string[]
    /** The user's relays to ask for relay lists. */
    relayUrls: readonly string[]
    /** All of the user's relays, when some of them are not asked now. */
    ownRelayUrls?: readonly string[]
    keepAllAuthors?: ReadonlySet<string>
    scope: string
    overlapSeconds: number
    retryPolicy?: RetryPolicy
    signal?: AbortSignal
  }): Promise<AuthorSourcesResult> {
    const result: AuthorSourcesResult = {
      eventsStored: 0,
      queries: [],
      authorRelayQueries: [],
    }
    const events = this.dependencies.events
    if (!events.listWriteRelays || options.authors.length === 0) return result

    const pull = async (
      relayUrl: string,
      authors: readonly string[],
      kind: AuthorSyncKind,
      retryPolicy: RetryPolicy,
    ): Promise<RelayQueryOutcome[]> => {
      const outcomes: RelayQueryOutcome[] = []
      for (const batch of batchAuthors(authors, AUTHOR_SYNC_FILTER_BATCH)) {
        if (options.signal?.aborted) break
        const answers = await this.syncAuthorsFromRelay({
          relayUrl,
          authors: batch,
          kind,
          baseScope: options.scope,
          overlapSeconds: options.overlapSeconds,
          retryPolicy,
          signal: options.signal,
          seenOutcomes: new Map(),
          maxEvents: Math.max(
            MAX_AUTHOR_RELAY_EVENTS,
            batch.length * MAX_AUTHOR_RELAY_EVENTS_EACH,
            batch.filter((author) => options.keepAllAuthors?.has(author)).length *
              MAX_AUTHOR_RELAY_EVENTS_KEEP_ALL,
          ),
          onStored: () => {
            result.eventsStored += 1
          },
          onDuplicate: () => {},
          onRejected: () => {},
        })
        outcomes.push(...answers)
        if (answers.some((outcome) => !outcome.completed)) break
      }
      return outcomes
    }

    const asked = unique(options.relayUrls.filter(Boolean))
    const ownRelays = unique([...(options.ownRelayUrls ?? []), ...asked])
    for (const relayUrl of asked) {
      result.queries.push(
        ...(await pull(
          relayUrl,
          options.authors,
          'relayList',
          options.retryPolicy ?? DEFAULT_RETRY_POLICY,
        )),
      )
    }

    const plan = planAuthorRelays(
      await events.listWriteRelays(options.authors),
      ownRelays,
    )
    for (const { relayUrl, authors } of plan) {
      for (const kind of ['trust', 'avatar', 'binding', 'rating'] as const) {
        if (options.signal?.aborted) break
        const outcomes = await pull(relayUrl, authors, kind, AUTHOR_RELAY_RETRY)
        result.authorRelayQueries.push(...outcomes)
        if (outcomes.some((outcome) => !outcome.completed)) break
      }
      this.dependencies.client.releaseRelay?.(relayUrl)
    }
    return result
  }

  /**
   * One-shot pull of trust and ratings about specific posts from any author
   * (reload after storage pruning). No `since` and no stored cursor: a
   * cursor would make the next reload skip the old events it must recover.
   * `complete` is true only when every post batch finished on at least one
   * relay without hitting the event cap, an error, or an abort.
   */
  async refreshXPostSubjects(options: {
    relayUrls: readonly string[]
    postIds: readonly string[]
    signal?: AbortSignal
    retryPolicy?: RetryPolicy
    maxEvents?: number
  }): Promise<{
    eventsStored: number
    queries: RelayQueryOutcome[]
    complete: boolean
  }> {
    const retryPolicy = options.retryPolicy ?? DEFAULT_RETRY_POLICY
    assertRetryPolicy(retryPolicy)
    const maxEvents =
      options.maxEvents ?? DEFAULT_GRAPH_SYNC_LIMITS.maxDiscoveryEvents ?? 400
    let eventsStored = 0
    const counters = {
      onStored: () => {
        eventsStored += 1
      },
      onDuplicate: () => {},
      onRejected: () => {},
    }
    const queries: RelayQueryOutcome[] = []
    const batches = batchXTrustSubjectIds(options.postIds)
    const completedScopes = new Set<string>()
    for (const relayUrl of unique(options.relayUrls.filter(Boolean))) {
      const seenOutcomes = new Map<string, EventIngestResult>()
      for (const batch of batches) {
        if (options.signal?.aborted) break
        const scope = `x-posts:${batch.join(',')}`
        const outcome = await this.queryPaged({
          relayUrl,
          scope,
          authorLabel: scope,
          retryPolicy,
          signal: options.signal,
          seenOutcomes,
          maxEvents,
          buildFilter: (pageSince, until, limit) => ({
            ...buildXPostSubjectFilter(batch, pageSince),
            ...(until === undefined ? {} : { until }),
            limit,
          }),
          since: undefined,
          perAuthorCursors: [],
          accept: isEligibleXPostStatement,
          limitError: () => new DiscoveryEventLimitReachedError(),
          ...counters,
        })
        queries.push(outcome)
        if (outcome.completed && !options.signal?.aborted) {
          completedScopes.add(scope)
        }
        if (
          outcome.error === 'Relay synchronization reached maxDiscoveryEvents'
        ) {
          break
        }
      }
    }
    const complete =
      batches.length > 0 &&
      batches.every((batch) => completedScopes.has(`x-posts:${batch.join(',')}`))
    return { eventsStored, queries, complete }
  }

  /**
   * One kind by these people from one relay. Those who are due for a full read
   * are asked for apart from the rest: one new person in a question would
   * otherwise fetch everything of the others again.
   */
  private async syncAuthorsFromRelay(
    input: Omit<
      Parameters<RelaySynchronizer['syncAuthorBatchFromRelay']>[0],
      'cursors'
    >,
  ): Promise<RelayQueryOutcome[]> {
    const scopes = input.authors.map(
      (author) =>
        `${input.baseScope}:kind:${EVENT_KIND[input.kind]}:author:${author}`,
    )
    const cursors = await this.dependencies.cursors.getCursors(
      input.relayUrl,
      scopes,
    )
    const full: AuthorCursor[] = []
    const newer: AuthorCursor[] = []
    input.authors.forEach((author, index) => {
      const previous = cursors[index]
      const since = this.sinceForAuthor(author, previous, input.overlapSeconds)
      const row = { author, scope: scopes[index]!, previous, since }
      if (since === undefined) full.push(row)
      else newer.push(row)
    })
    const outcomes: RelayQueryOutcome[] = []
    for (const rows of [full, newer]) {
      if (rows.length === 0) continue
      const outcome = await this.syncAuthorBatchFromRelay({
        ...input,
        authors: rows.map((row) => row.author),
        cursors: rows,
      })
      outcomes.push(outcome)
      if (outcome.unanswered) break
    }
    return outcomes
  }

  private async syncAuthorBatchFromRelay(input: {
    relayUrl: string
    authors: readonly string[]
    kind: AuthorSyncKind
    baseScope: string
    overlapSeconds: number
    retryPolicy: RetryPolicy
    signal?: AbortSignal
    seenOutcomes: Map<string, EventIngestResult>
    maxEvents: number
    room?: ClaimRoom
    capFor?: (author: string) => number
    authorCounts?: Map<string, number>
    cursors: AuthorCursor[]
    onStored: () => void
    onDuplicate: () => void
    onRejected: () => void
  }): Promise<RelayQueryOutcome> {
    const authors = [...input.authors].sort()
    const expectedKind = EVENT_KIND[input.kind]
    const scope = `${input.baseScope}:kind:${expectedKind}:${
      authors.length === 1
        ? `author:${authors[0]}`
        : `authors:${authors.length}`
    }`
    const sinces = input.cursors.map((row) => row.since)
    const since = sinces.includes(undefined)
      ? undefined
      : Math.min(...(sinces as number[]))
    const authorSet = new Set(authors)
    const authorLabel =
      authors.length === 1 ? authors[0]! : `${authors.length} authors`
    const { capFor, authorCounts } = input

    return this.queryPaged({
      relayUrl: input.relayUrl,
      scope,
      authorLabel,
      retryPolicy: input.retryPolicy,
      signal: input.signal,
      seenOutcomes: input.seenOutcomes,
      maxEvents: input.maxEvents,
      room: input.room,
      buildFilter: (pageSince, until, limit) => {
        // Someone who reached the cap is left out of the pages that follow.
        const open = authors.filter(
          (author) =>
            !capFor || (authorCounts?.get(author) ?? 0) < capFor(author),
        )
        return open.length === 0
          ? undefined
          : {
              ...buildAuthorKindFilter(input.kind, open, pageSince, until),
              limit,
            }
      },
      since,
      perAuthorCursors: input.cursors,
      accept: (event) => {
        if (event.kind !== expectedKind) return false
        if (!authorSet.has(event.pubkey)) return false
        if (input.kind === 'rating') {
          return isXRatingStatement(event.tags)
        }
        if (input.kind === 'avatar' || input.kind === 'binding') {
          return isXAccountStatement(event.tags)
        }
        return true
      },
      capFor,
      authorCounts,
      limitError: () => new EventLimitReachedError(),
      onStored: input.onStored,
      onDuplicate: input.onDuplicate,
      onRejected: input.onRejected,
    })
  }

  private async syncXSubjectsFromRelay(input: {
    relayUrl: string
    twitterIds: readonly string[]
    baseScope: string
    overlapSeconds: number
    retryPolicy: RetryPolicy
    signal?: AbortSignal
    seenOutcomes: Map<string, EventIngestResult>
    maxEvents: number
    onStored: () => void
    onDuplicate: () => void
    onRejected: () => void
  }): Promise<RelayQueryOutcome> {
    const scope = xSubjectBatchSyncScope(input.baseScope, input.twitterIds)
    const cursor = await this.dependencies.cursors.getCursor(
      input.relayUrl,
      scope,
    )
    const since = this.sinceFromCursor(cursor, input.overlapSeconds)
    const author = `x:${[...input.twitterIds].sort().join(',')}`
    return this.queryPaged({
      relayUrl: input.relayUrl,
      scope,
      authorLabel: author,
      retryPolicy: input.retryPolicy,
      signal: input.signal,
      seenOutcomes: input.seenOutcomes,
      maxEvents: input.maxEvents,
      buildFilter: (pageSince, until, limit) => ({
        ...buildXAccountTrustDiscoveryFilter(input.twitterIds, pageSince),
        ...(until === undefined ? {} : { until }),
        limit,
      }),
      since,
      perAuthorCursors: [
        { author, scope, previous: cursor },
      ],
      accept: (event) =>
        (event.kind === AVATAR_TRUST_KIND ||
          event.kind === BINDING_STATEMENT_KIND) &&
        isXAccountStatement(event.tags),
      limitError: () =>
        new DiscoveryEventLimitReachedError(),
      onStored: input.onStored,
      onDuplicate: input.onDuplicate,
      onRejected: input.onRejected,
    })
  }

  private sinceFromCursor(
    cursor: SyncCursor | undefined,
    overlapSeconds: number,
  ): number | undefined {
    if (cursor === undefined) return undefined
    return Math.floor(cursor.lastEoseAt / X_REFRESH_INTERVAL_MS) ===
      Math.floor(this.clock.now() / X_REFRESH_INTERVAL_MS)
      ? lastSeenSince(
          cursor,
          overlapSeconds,
          Math.floor(this.clock.now() / 1_000),
        )
      : undefined
  }

  /**
   * Undefined asks for everything: the first time, and then once a week. The
   * day differs per person, so a network is not fetched again all at once.
   */
  private sinceForAuthor(
    author: string,
    cursor: SyncCursor | undefined,
    overlapSeconds: number,
  ): number | undefined {
    if (!cursor?.lastEoseAt) return undefined
    const now = this.clock.now()
    const offset =
      (Number.parseInt(author.slice(0, 8), 16) / 2 ** 32) *
      AUTHOR_REFRESH_INTERVAL_MS
    const week = (at: number) =>
      Math.floor((at + offset) / AUTHOR_REFRESH_INTERVAL_MS)
    if (week(cursor.lastEoseAt) !== week(now)) return undefined
    return authorSince(cursor, overlapSeconds, Math.floor(now / 1_000))
  }

  private async queryPaged(input: {
    relayUrl: string
    scope: string
    authorLabel: string
    retryPolicy: RetryPolicy
    signal?: AbortSignal
    seenOutcomes: Map<string, EventIngestResult>
    maxEvents: number
    room?: ClaimRoom
    /** Undefined when there is nobody left to ask about. */
    buildFilter: (
      since: number | undefined,
      until: number | undefined,
      limit: number,
    ) => Filter | undefined
    since: number | undefined
    perAuthorCursors: Array<{
      author: string
      scope: string
      previous: SyncCursor | undefined
    }>
    accept: (event: Event) => boolean
    capFor?: (author: string) => number
    authorCounts?: Map<string, number>
    limitError: () => Error
    onStored: () => void
    onDuplicate: () => void
    onRejected: () => void
  }): Promise<RelayQueryOutcome> {
    const maxSeenByAuthor = new Map<string, number>()
    for (const row of input.perAuthorCursors) {
      maxSeenByAuthor.set(row.author, row.previous?.lastSeenCreatedAt ?? 0)
    }

    for (let attempt = 1; attempt <= input.retryPolicy.maxAttempts; attempt += 1) {
      try {
        let until: number | undefined
        let unsaturated = false
        let fullPage = SMALLEST_RELAY_PAGE
        let pageSize = SYNC_PAGE_SIZE
        for (let page = 0; page < MAX_PAGES; page += 1) {
          const remaining = input.maxEvents - input.seenOutcomes.size
          if (remaining < 1) throw input.limitError()
          const pageLimit = Math.min(pageSize, remaining)
          const filter = input.buildFilter(input.since, until, pageLimit)
          if (!filter) {
            unsaturated = true
            break
          }
          let pageCount = 0
          let minCreated: number | undefined
          await this.dependencies.client.query({
            relayUrl: input.relayUrl,
            filter,
            signal: input.signal,
            onEvent: async (event: Event) => {
              pageCount += 1
              minCreated =
                minCreated === undefined
                  ? event.created_at
                  : Math.min(minCreated, event.created_at)
              await this.ingestPagedEvent(event, input, maxSeenByAuthor)
            },
          })
          // A relay may give fewer than asked for and still hold more.
          if (pageCount < Math.min(pageLimit, fullPage)) {
            unsaturated = true
            break
          }
          fullPage = Math.max(fullPage, pageCount)
          if (minCreated === undefined) {
            unsaturated = true
            break
          }
          if (until !== undefined && minCreated >= until) {
            // More claims from one second than fit on a page. Ask once for as
            // many as the relay gives, then go on with what is older.
            if (pageSize === SYNC_PAGE_SIZE) {
              pageSize = SAME_SECOND_PAGE_SIZE
              continue
            }
            minCreated -= 1
          }
          until = minCreated
          pageSize = SYNC_PAGE_SIZE
        }

        if (unsaturated) {
          const now = this.clock.now()
          await this.dependencies.cursors.setCursors(
            input.perAuthorCursors.map((row) => ({
              relayUrl: input.relayUrl,
              scope: row.scope,
              lastSeenCreatedAt: maxSeenByAuthor.get(row.author) ?? 0,
              lastEoseAt: now,
              retry: { attempts: 0 },
            })),
          )
          return {
            relayUrl: input.relayUrl,
            author: input.authorLabel,
            scope: input.scope,
            attempts: attempt,
            completed: true,
          }
        }

        await this.persistRetry(
          input.relayUrl,
          input.perAuthorCursors,
          attempt,
          'saturated',
        )
        return {
          relayUrl: input.relayUrl,
          author: input.authorLabel,
          scope: input.scope,
          attempts: attempt,
          completed: false,
          error: 'Relay query saturated before EOSE',
        }
      } catch (error) {
        if (
          error instanceof EventLimitReachedError ||
          error instanceof DiscoveryEventLimitReachedError ||
          attempt >= input.retryPolicy.maxAttempts
        ) {
          const limited =
            error instanceof EventLimitReachedError ||
            error instanceof DiscoveryEventLimitReachedError
          await this.persistRetry(
            input.relayUrl,
            input.perAuthorCursors,
            attempt,
            errorMessage(error),
          )
          return {
            relayUrl: input.relayUrl,
            author: input.authorLabel,
            scope: input.scope,
            attempts: attempt,
            completed: false,
            error: errorMessage(error),
            ...(limited ? {} : { unanswered: true }),
            ...(error instanceof EventLimitReachedError && input.room
              ? { networkFull: true }
              : {}),
          }
        }
        const delayMs = retryDelayMs(
          input.retryPolicy,
          attempt,
          this.random,
        )
        await this.dependencies.onRetry?.({
          relayUrl: input.relayUrl,
          scope: input.scope,
          attempt,
          delayMs,
          error,
        })
        try {
          await this.clock.sleep(delayMs, input.signal)
        } catch (sleepError) {
          await this.persistRetry(
            input.relayUrl,
            input.perAuthorCursors,
            attempt,
            errorMessage(sleepError),
          )
          return {
            relayUrl: input.relayUrl,
            author: input.authorLabel,
            scope: input.scope,
            attempts: attempt,
            completed: false,
            error: errorMessage(sleepError),
          }
        }
        if (input.signal?.aborted) {
          await this.persistRetry(
            input.relayUrl,
            input.perAuthorCursors,
            attempt,
            'aborted',
          )
          return {
            relayUrl: input.relayUrl,
            author: input.authorLabel,
            scope: input.scope,
            attempts: attempt,
            completed: false,
            error: 'aborted',
          }
        }
      }
    }

    throw new Error('Unreachable relay retry state')
  }

  private async ingestPagedEvent(
    event: Event,
    input: {
      relayUrl: string
      seenOutcomes: Map<string, EventIngestResult>
      maxEvents: number
      room?: ClaimRoom
      accept: (event: Event) => boolean
      capFor?: (author: string) => number
      authorCounts?: Map<string, number>
      limitError: () => Error
      onStored: () => void
      onDuplicate: () => void
      onRejected: () => void
    },
    maxSeenByAuthor: Map<string, number>,
  ): Promise<void> {
    let ingestResult = input.seenOutcomes.get(event.id)
    if (ingestResult !== undefined) {
      input.onDuplicate()
    } else {
      if (
        input.seenOutcomes.size >= input.maxEvents ||
        (input.room !== undefined && input.room.left < 1)
      ) {
        throw input.limitError()
      }
      const authorCount = input.authorCounts?.get(event.pubkey) ?? 0
      if (
        input.capFor !== undefined &&
        authorCount >= input.capFor(event.pubkey)
      ) {
        ingestResult = 'rejected'
      } else if (!input.accept(event)) {
        ingestResult = 'rejected'
      } else {
        ingestResult = await this.dependencies.events.ingestEvent(event)
      }
      input.seenOutcomes.set(event.id, ingestResult)
      input.authorCounts?.set(event.pubkey, authorCount + 1)
      if (ingestResult === 'stored') {
        input.onStored()
        if (input.room) input.room.left -= 1
      } else if (ingestResult === 'duplicate') {
        input.onDuplicate()
      } else {
        input.onRejected()
      }
    }
    if (ingestResult !== 'rejected') {
      maxSeenByAuthor.set(
        event.pubkey,
        Math.max(maxSeenByAuthor.get(event.pubkey) ?? 0, event.created_at),
      )
    }
    await this.dependencies.onProvenance?.({
      relayUrl: input.relayUrl,
      eventId: event.id,
      observedAt: this.clock.now(),
      ingestResult,
    })
  }

  private async persistRetry(
    relayUrl: string,
    rows: Array<{ author: string; scope: string; previous: SyncCursor | undefined }>,
    attempt: number,
    lastError: string,
  ): Promise<void> {
    const now = this.clock.now()
    await this.dependencies.cursors.setCursors(
      rows.map((row) => ({
        relayUrl,
        scope: row.scope,
        lastSeenCreatedAt: row.previous?.lastSeenCreatedAt ?? 0,
        lastEoseAt: row.previous?.lastEoseAt ?? 0,
        retry: {
          attempts: attempt,
          nextRetryAt: now,
          lastError,
        },
      })),
    )
  }
}
