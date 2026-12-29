import type { Event, Filter } from 'nostr-tools'
import { RATING_STATEMENT_KIND } from '../lib/nostr/kind-37914'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-37911'
import { X_TRUST_SCOPE } from '../shared/x-identity'
import { TRUST_STATEMENT_KIND } from './graph'
import {
  buildAuthorsRatingSyncFilter,
  buildAuthorsScopedKindSyncFilter,
  buildAuthorsTrustSyncFilter,
  buildGlobalKindSyncFilter,
  frontierKindSyncScope,
  globalKindSyncScope,
  liveAuthorGroups,
} from './filters'
import { retryDelayMs } from './retry'
import { authorSince } from './synchronizer'
import {
  type Clock,
  type EventIngestResult,
  type RelayProvenance,
  type RelayQueryClient,
  type RelaySubscribeClient,
  type RelaySubscription,
  type RetryPolicy,
  type SyncCursorRepository,
  systemClock,
} from './types'

export const GLOBAL_SYNC_KINDS = [
  TRUST_STATEMENT_KIND,
  AVATAR_TRUST_KIND,
  BINDING_STATEMENT_KIND,
  RATING_STATEMENT_KIND,
] as const

export type LiveSyncMode = 'frontier' | 'global'
export type LiveSyncStatus =
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'partial'
  | 'stopped'

/** A relay that stayed open this long starts again with the short delay. */
const STABLE_CONNECTION_MS = 60_000
const RECONNECT_DELAY: RetryPolicy = {
  maxAttempts: 1,
  initialDelayMs: 1_000,
  maxDelayMs: 5 * 60_000,
  multiplier: 2,
  jitterRatio: 0.2,
}
const FRONTIER_REPLACE_DEBOUNCE_MS = 1_500

export interface LiveKindStat {
  kind: number
  received: number
  stored: number
  lastCheckpoint?: number
}

export interface LiveSyncSupervisorDependencies {
  client: RelayQueryClient & Partial<RelaySubscribeClient>
  cursors: SyncCursorRepository
  ingest: (event: Event) => Promise<EventIngestResult>
  onProvenance?: (observation: RelayProvenance) => void | Promise<void>
  onStatus?: (state: LiveSyncStatus) => void
  clock?: Clock
}

export interface LiveSyncStartOptions {
  relayUrls: readonly string[]
  mode: LiveSyncMode
  authors?: readonly string[]
  /** Keys whose claim on an account is awaited. Nothing else of theirs is read. */
  awaited?: readonly string[]
  scope: string
  overlapSeconds: number
  signal?: AbortSignal
}

interface QueuedLiveEvent {
  event: Event
  relayUrl: string
  scope: string
  kind: number
}

interface LiveRequest {
  filter: Filter
  scope: string
  kind: number
}

interface OpenSubscription {
  relayUrl: string
  closed: boolean
  handle?: RelaySubscription
}

function frontierFilter(
  kind: (typeof GLOBAL_SYNC_KINDS)[number],
  authors: readonly string[],
  since: number | undefined,
): Filter {
  switch (kind) {
    case TRUST_STATEMENT_KIND:
      return buildAuthorsTrustSyncFilter(authors, since)
    case RATING_STATEMENT_KIND:
      return buildAuthorsRatingSyncFilter(authors, since)
    default:
      return buildAuthorsScopedKindSyncFilter(kind, authors, since)
  }
}

function sameMembers(left: readonly string[], right: readonly string[]): boolean {
  const members = new Set(left)
  return members.size === new Set(right).size && right.every((value) => members.has(value))
}

export class LiveSyncSupervisor {
  readonly #deps: LiveSyncSupervisorDependencies
  readonly #clock: Clock
  #subscriptions: OpenSubscription[] = []
  #queue: QueuedLiveEvent[] = []
  #flushChain: Promise<void> = Promise.resolve()
  /** Opens run one after another; a request during an open is not lost. */
  #openChain: Promise<void> = Promise.resolve()
  /** Changes on stop, so work that was under way does not touch a new run. */
  #run = 0
  /** Relays that closed and have not answered since. */
  readonly #waiting = new Set<string>()
  readonly #failures = new Map<string, number>()
  readonly #openedAt = new Map<string, number>()
  readonly #reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** Relay scopes with an event that could not be stored: the cursor stays. */
  readonly #unstored = new Set<string>()
  #authors: string[] = []
  #awaited: string[] = []
  #options?: LiveSyncStartOptions
  #replaceTimer: ReturnType<typeof setTimeout> | undefined
  #started = false
  #highWater = new Map<string, number>()
  #kindStats = new Map<number, LiveKindStat>()

  constructor(dependencies: LiveSyncSupervisorDependencies) {
    this.#deps = dependencies
    this.#clock = dependencies.clock ?? systemClock
  }

  get running(): boolean {
    return this.#started
  }

  get kindStats(): LiveKindStat[] {
    return [...this.#kindStats.values()].sort((left, right) => left.kind - right.kind)
  }

  async start(options: LiveSyncStartOptions): Promise<void> {
    this.stop()
    this.#options = options
    this.#authors = [...new Set(options.authors ?? [])]
    this.#awaited = [...new Set(options.awaited ?? [])]
    this.#started = true
    this.#deps.onStatus?.('connecting')
    await this.#open(options.relayUrls)
    this.#emitStatus()
  }

  stop(): void {
    this.#started = false
    this.#run += 1
    for (const timer of this.#reconnectTimers.values()) clearTimeout(timer)
    this.#reconnectTimers.clear()
    this.#waiting.clear()
    this.#failures.clear()
    if (this.#replaceTimer !== undefined) {
      clearTimeout(this.#replaceTimer)
      this.#replaceTimer = undefined
    }
    this.#closeSubscriptions('attentionx live sync stopped')
    this.#queue = []
    this.#deps.onStatus?.('stopped')
  }

  /**
   * Follow a new active relay list. Removed relays have their sockets
   * closed, new ones are opened, the rest stays as it is.
   */
  async replaceRelays(relayUrls: readonly string[]): Promise<void> {
    if (!this.#started || !this.#options) return
    const next = [...new Set(relayUrls.filter(Boolean))]
    const previous = this.#options.relayUrls
    const removed = previous.filter((url) => !next.includes(url))
    const added = next.filter((url) => !previous.includes(url))
    if (removed.length === 0 && added.length === 0) return
    this.#options = { ...this.#options, relayUrls: next }
    for (const url of removed) {
      clearTimeout(this.#reconnectTimers.get(url))
      this.#reconnectTimers.delete(url)
      this.#waiting.delete(url)
      this.#failures.delete(url)
      this.#closeSubscriptions('attentionx relay removed', url)
      this.#deps.client.releaseRelay?.(url)
    }
    this.#deps.onStatus?.('reconnecting')
    await this.#open(added)
    this.#emitStatus()
  }

  replaceAuthors(
    authors: readonly string[],
    awaited: readonly string[] = [],
  ): void {
    if (!this.#started || this.#options?.mode !== 'frontier') return
    if (sameMembers(authors, this.#authors) && sameMembers(awaited, this.#awaited)) {
      return
    }
    this.#authors = [...new Set(authors)].sort()
    this.#awaited = [...new Set(awaited)].sort()
    if (this.#replaceTimer !== undefined) clearTimeout(this.#replaceTimer)
    this.#replaceTimer = setTimeout(() => {
      this.#replaceTimer = undefined
      if (!this.#started || !this.#options) return
      this.#deps.onStatus?.('reconnecting')
      void this.#reopen(this.#options.relayUrls)
    }, FRONTIER_REPLACE_DEBOUNCE_MS)
  }

  #emitStatus(): void {
    if (!this.#started || !this.#deps.client.subscribe) return
    const relays = this.#options?.relayUrls.length ?? 0
    if (this.#waiting.size === 0) this.#deps.onStatus?.('live')
    else if (this.#waiting.size < relays) this.#deps.onStatus?.('partial')
    else this.#deps.onStatus?.('reconnecting')
  }

  /** Close every subscription, or only those on one relay. */
  #closeSubscriptions(reason: string, relayUrl?: string): void {
    const open: OpenSubscription[] = []
    for (const sub of this.#subscriptions) {
      if (relayUrl !== undefined && sub.relayUrl !== relayUrl) {
        open.push(sub)
        continue
      }
      sub.closed = true
      try {
        sub.handle?.close(reason)
      } catch {
        /* ignore */
      }
    }
    this.#subscriptions = open
  }

  #open(relayUrls: readonly string[]): Promise<void> {
    const run = this.#run
    const opened = this.#openChain.then(async () => {
      for (const relayUrl of relayUrls) await this.#openRelay(relayUrl, run)
    })
    this.#openChain = opened.catch(() => undefined)
    return opened
  }

  async #reopen(relayUrls: readonly string[]): Promise<void> {
    try {
      await this.#open(relayUrls)
      this.#emitStatus()
    } catch {
      /* worker shutdown / closed database */
    }
  }

  /** Reconnect one relay. The others keep their subscriptions. */
  #scheduleReconnect(relayUrl: string): void {
    if (this.#reconnectTimers.has(relayUrl)) return
    const openFor = this.#clock.now() - (this.#openedAt.get(relayUrl) ?? 0)
    const failures =
      openFor >= STABLE_CONNECTION_MS
        ? 1
        : (this.#failures.get(relayUrl) ?? 0) + 1
    this.#failures.set(relayUrl, failures)
    this.#waiting.add(relayUrl)
    this.#reconnectTimers.set(
      relayUrl,
      setTimeout(
        () => {
          this.#reconnectTimers.delete(relayUrl)
          void this.#reopen([relayUrl])
        },
        retryDelayMs(RECONNECT_DELAY, failures),
      ),
    )
    this.#emitStatus()
  }

  async #openRelay(relayUrl: string, run: number): Promise<void> {
    if (run !== this.#run) return
    const client = this.#deps.client
    if (!client.subscribe) {
      this.#deps.onStatus?.('partial')
      return
    }
    const requests = await this.#requestsFor(relayUrl)
    const options = this.#options
    if (run !== this.#run || !options?.relayUrls.includes(relayUrl)) return
    this.#closeSubscriptions('attentionx replace subscriptions', relayUrl)
    this.#openedAt.set(relayUrl, this.#clock.now())
    const unanswered = new Map<string, number>()
    for (const { scope } of requests) {
      this.#unstored.delete(`${relayUrl}|${scope}`)
      unanswered.set(scope, (unanswered.get(scope) ?? 0) + 1)
    }
    for (const { filter, scope, kind } of requests) {
      const sub: OpenSubscription = { relayUrl, closed: false }
      let answered = false
      this.#subscriptions.push(sub)
      sub.handle = client.subscribe({
        relayUrl,
        filter,
        signal: options.signal,
        onEvent: (event) => {
          if (!sub.closed) this.#enqueue({ event, relayUrl, scope, kind })
        },
        onEose: () => {
          if (sub.closed || answered) return
          answered = true
          if (this.#waiting.delete(relayUrl)) this.#emitStatus()
          // Author batches share one cursor: move it after the last of them.
          const left = (unanswered.get(scope) ?? 0) - 1
          unanswered.set(scope, left)
          if (left > 0) return
          this.#afterFlush(async () => {
            if (run === this.#run) await this.#checkpoint(relayUrl, scope, kind)
          })
        },
        onClose: () => {
          if (sub.closed || !this.#started || options.signal?.aborted) return
          sub.closed = true
          this.#scheduleReconnect(relayUrl)
        },
      })
    }
  }

  async #requestsFor(relayUrl: string): Promise<LiveRequest[]> {
    const options = this.#options
    if (!options) return []
    const nowSeconds = Math.floor(this.#clock.now() / 1_000)
    const overlap = Math.max(0, Math.floor(options.overlapSeconds))
    const requests: LiveRequest[] = []

    if (options.mode === 'global') {
      for (const kind of GLOBAL_SYNC_KINDS) {
        this.#ensureKindStat(kind)
        const scope = globalKindSyncScope(options.scope, kind)
        const since = await this.#sinceForScope(
          relayUrl,
          scope,
          overlap,
          nowSeconds,
          true,
        )
        const extra =
          kind === TRUST_STATEMENT_KIND ? undefined : { '#s': [X_TRUST_SCOPE] }
        requests.push({
          filter: buildGlobalKindSyncFilter(kind, since, extra),
          scope,
          kind,
        })
      }
      return requests
    }

    const since = new Map<number, number>()
    for (const kind of GLOBAL_SYNC_KINDS) {
      this.#ensureKindStat(kind)
      since.set(
        kind,
        await this.#frontierSince(
          relayUrl,
          frontierKindSyncScope(options.scope, kind),
          kind,
          overlap,
          nowSeconds,
        ),
      )
    }
    for (const kind of GLOBAL_SYNC_KINDS) {
      const authors =
        kind === BINDING_STATEMENT_KIND
          ? [...new Set([...this.#authors, ...this.#awaited])]
          : this.#authors
      for (const batch of liveAuthorGroups(authors)) {
        requests.push({
          filter: frontierFilter(kind, batch, since.get(kind)),
          scope: frontierKindSyncScope(options.scope, kind),
          kind,
        })
      }
    }
    return requests
  }

  async #frontierSince(
    relayUrl: string,
    liveScope: string,
    kind: number,
    overlap: number,
    nowSeconds: number,
  ): Promise<number> {
    const live = await this.#deps.cursors.getCursor(relayUrl, liveScope)
    if (live) {
      return this.#sinceCursor(live.lastSeenCreatedAt, overlap, nowSeconds)
    }
    const authorScopes = this.#authors.map(
      (author) => `${this.#options?.scope}:kind:${kind}:author:${author}`,
    )
    return this.#minSince(relayUrl, authorScopes, overlap, nowSeconds)
  }

  async #sinceForScope(
    relayUrl: string,
    scope: string,
    overlap: number,
    nowSeconds: number,
    firstEnableNow: boolean,
  ): Promise<number> {
    const cursor = await this.#deps.cursors.getCursor(relayUrl, scope)
    if (cursor === undefined) {
      return firstEnableNow ? Math.max(0, nowSeconds - overlap) : nowSeconds
    }
    return this.#sinceCursor(cursor.lastSeenCreatedAt, overlap, nowSeconds)
  }

  async #minSince(
    relayUrl: string,
    scopes: readonly string[],
    overlap: number,
    nowSeconds: number,
  ): Promise<number> {
    if (scopes.length === 0) return Math.max(0, nowSeconds - overlap)
    let min = nowSeconds
    let found = false
    for (const cursor of await this.#deps.cursors.getCursors(relayUrl, scopes)) {
      if (!cursor) continue
      found = true
      min = Math.min(min, authorSince(cursor, overlap, nowSeconds))
    }
    return found ? min : Math.max(0, nowSeconds - overlap)
  }

  /**
   * An event dated ahead of the clock must not move the cursor past now, or
   * everything published until that date would be skipped.
   */
  #trackHighWater(relayUrl: string, scope: string, createdAt: number): void {
    const key = `${relayUrl}|${scope}`
    const seen = Math.min(createdAt, Math.floor(this.#clock.now() / 1_000))
    const previous = this.#highWater.get(key) ?? 0
    if (seen > previous) this.#highWater.set(key, seen)
  }

  #sinceCursor(
    lastSeenCreatedAt: number,
    overlap: number,
    nowSeconds: number,
  ): number {
    return Math.max(0, Math.min(lastSeenCreatedAt, nowSeconds) - overlap)
  }

  #ensureKindStat(kind: number): LiveKindStat {
    const current = this.#kindStats.get(kind)
    if (current) return current
    const created: LiveKindStat = { kind, received: 0, stored: 0 }
    this.#kindStats.set(kind, created)
    return created
  }

  /** The queue is as long as the relays make it: dropping events loses them. */
  #enqueue(item: QueuedLiveEvent): void {
    this.#queue.push(item)
    this.#afterFlush(() => this.#runFlush())
  }

  #afterFlush(work: () => Promise<void>): void {
    this.#flushChain = this.#flushChain.then(work, work)
  }

  async #runFlush(): Promise<void> {
    for (let item = this.#queue.shift(); item; item = this.#queue.shift()) {
      const stat = this.#ensureKindStat(item.kind)
      stat.received += 1
      let ingestResult: EventIngestResult
      try {
        ingestResult = await this.#deps.ingest(item.event)
      } catch {
        this.#unstored.add(`${item.relayUrl}|${item.scope}`)
        continue
      }
      this.#trackHighWater(item.relayUrl, item.scope, item.event.created_at)
      if (ingestResult === 'stored') stat.stored += 1
      await this.#deps.onProvenance?.({
        relayUrl: item.relayUrl,
        eventId: item.event.id,
        observedAt: this.#clock.now(),
        ingestResult,
      })
    }
  }

  async #checkpoint(
    relayUrl: string,
    scope: string,
    kind: number,
  ): Promise<void> {
    try {
      const key = `${relayUrl}|${scope}`
      if (this.#unstored.has(key)) return
      const previous = await this.#deps.cursors.getCursor(relayUrl, scope)
      const lastSeenCreatedAt = Math.max(
        previous?.lastSeenCreatedAt ?? 0,
        this.#highWater.get(key) ?? 0,
      )
      const lastEoseAt = this.#clock.now()
      await this.#deps.cursors.setCursor({
        relayUrl,
        scope,
        lastSeenCreatedAt,
        lastEoseAt,
        retry: { attempts: 0 },
      })
      const stat = this.#ensureKindStat(kind)
      stat.lastCheckpoint = lastEoseAt
    } catch {
      /* worker shutdown / closed database */
    }
  }
}
