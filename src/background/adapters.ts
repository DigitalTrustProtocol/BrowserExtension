import { SimplePool, type Event, type Filter } from 'nostr-tools'
import {
  RelayUnreachableError,
  type EventIngestResult,
  type OutboxEntry,
  type OutboxRepository,
  type RelayDeliveryState,
  type RelayEventRepository,
  type RelayPublishClient,
  type RelayQueryClient,
  type RelaySubscribeClient,
  type RelaySubscribeRequest,
  type RelaySubscription,
  type SyncCursor,
  type SyncCursorRepository,
} from '../relay'
import {
  AttentionXRepository,
  eventAddress,
  type EventRecord,
  type OutboxRelayState,
} from '../storage'
import {
  isSocketLikeError,
  logRelayFailure,
  logRelaySuccess,
  relayUrlsFromError,
} from '../storage/relay-health-log'
import {
  isFutureDated,
  isNewerAddressable,
} from '../lib/nostr/addressable-tags'
import {
  isValidRelayList,
  RELAY_LIST_KIND,
  writeRelaysFromList,
} from '../lib/nostr/kind-10002'
import {
  TRUST_STATEMENT_KIND,
  validateKind37909Event,
} from '../lib/nostr/kind-37909'
import {
  AVATAR_TRUST_KIND,
  validateKind37910Event,
} from '../lib/nostr/kind-37910'
import {
  BINDING_STATEMENT_KIND,
  validateKind37911Event,
} from '../lib/nostr/kind-37911'
import {
  RATING_STATEMENT_KIND,
  validateKind37914Event,
} from '../lib/nostr/kind-37914'
import {
  isXAccountStatement,
  isXRatingStatement,
} from '../shared/x-identity'

const QUERY_TIMEOUT_MS = 5_000
const LIBRARY_EOSE_TIMEOUT_MS = QUERY_TIMEOUT_MS + 1_000
const DEFAULT_QUERY_EVENT_LIMIT = 1_000
const NORMAL_EOSE_REASON = 'attentionx received eose'
const TIMEOUT_REASON = 'attentionx query timeout'
const OVERFLOW_REASON = 'attentionx query overflow'
const NOT_AGREED = 'The user has not agreed yet, or not chosen Live or Demo'
/** nostr-tools publish errors that are not a reply from the relay. */
const NO_RELAY_ANSWER =
  /^(connection failure:|relay connection |websocket closed|publish timed out)/i

export interface RelayEventQuery {
  queryEvents(
    relayUrls: readonly string[],
    filter: Filter,
    signal?: AbortSignal,
  ): Promise<Event[]>
}

export class SimplePoolAdapter
  implements
    RelayQueryClient,
    RelayPublishClient,
    RelayEventQuery,
    RelaySubscribeClient
{
  readonly #pool: SimplePool
  readonly #mayAsk?: () => Promise<boolean>

  /** `mayAsk` says whether relays may be asked now. Whoever subscribes checks it first. */
  constructor(
    pool = new SimplePool({ enableReconnect: false }),
    mayAsk?: () => Promise<boolean>,
  ) {
    this.#pool = pool
    this.#mayAsk = mayAsk
  }

  async query(request: Parameters<RelayQueryClient['query']>[0]): Promise<void> {
    const events = await this.queryEvents(
      [request.relayUrl],
      request.filter,
      request.signal,
    )
    for (const event of events) {
      if (request.signal?.aborted) throw abortError()
      await request.onEvent(event)
    }
  }

  async queryEvents(
    relayUrls: readonly string[],
    filter: Filter,
    signal?: AbortSignal,
  ): Promise<Event[]> {
    if (signal?.aborted) throw abortError()
    if (this.#mayAsk && !(await this.#mayAsk())) throw new Error(NOT_AGREED)
    if (relayUrls.length > 1) return this.#queryEach(relayUrls, filter, signal)
    const eventLimit =
      Number.isSafeInteger(filter.limit) && (filter.limit ?? 0) > 0
        ? filter.limit!
        : DEFAULT_QUERY_EVENT_LIMIT
    const boundedFilter = { ...filter, limit: eventLimit }

    try {
      const events = await new Promise<Event[]>((resolve, reject) => {
        const collected: Event[] = []
        let settled = false
        let subscription: ReturnType<SimplePool['subscribe']> | undefined
        const timer = setTimeout(() => {
          finish(() => reject(new Error('Relay query timed out before EOSE')))
          void subscription?.close(TIMEOUT_REASON)
        }, QUERY_TIMEOUT_MS)
        const finish = (callback: () => void) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          callback()
        }
        const onAbort = () => {
          finish(() => reject(abortError()))
          void subscription?.close('attentionx query aborted')
        }
        signal?.addEventListener('abort', onAbort, { once: true })

        subscription = this.#pool.subscribe([...relayUrls], boundedFilter, {
          maxWait: LIBRARY_EOSE_TIMEOUT_MS,
          abort: signal,
          onevent: (event) => {
            if (settled) return
            if (collected.length >= eventLimit) {
              finish(() =>
                reject(new Error(`Relay query exceeded limit ${eventLimit}`)),
              )
              void subscription?.close(OVERFLOW_REASON)
              return
            }
            collected.push(event)
          },
          // The pool also calls this when a relay fails, and `onclose` right after
          // it. So wait a moment: a failed relay is not a complete, empty answer.
          oneose: () => {
            queueMicrotask(() => {
              finish(() => resolve(collected))
              void subscription?.close(NORMAL_EOSE_REASON)
            })
          },
          onclose: (reasons) => {
            finish(() => {
              const reason = reasons.map((value) => value.reason).join('; ')
              reject(new Error(`Relay query closed before EOSE: ${reason}`))
            })
          },
        })
      })
      for (const url of relayUrls) {
        void logRelaySuccess(url)
      }
      return events
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        const message =
          error instanceof Error ? error.message : 'Relay query failed'
        for (const url of relayUrlsFromError(error, relayUrls)) {
          void logRelayFailure({
            relayUrl: url,
            kind: isSocketLikeError(error) ? 'websocket' : 'query',
            message,
          })
        }
      }
      throw error
    }
  }

  /** Each relay by itself: one that fails does not spoil what another says. */
  async #queryEach(
    relayUrls: readonly string[],
    filter: Filter,
    signal?: AbortSignal,
  ): Promise<Event[]> {
    const answers = await Promise.allSettled(
      relayUrls.map((url) => this.queryEvents([url], filter, signal)),
    )
    if (signal?.aborted) throw abortError()
    const events = new Map<string, Event>()
    let failure: unknown
    let answered = false
    for (const answer of answers) {
      if (answer.status === 'rejected') {
        failure ??= answer.reason
        continue
      }
      answered = true
      for (const event of answer.value) events.set(event.id, event)
    }
    if (!answered) throw failure
    return [...events.values()]
  }

  subscribe(request: RelaySubscribeRequest): RelaySubscription {
    let closed = false
    let failed = false
    const subscription = this.#pool.subscribe(
      [request.relayUrl],
      request.filter,
      {
        abort: request.signal,
        onevent: (event) => {
          if (closed) return
          void request.onEvent(event)
        },
        // As in `queryEvents`: after a failure `onclose` follows at once.
        oneose: () => {
          queueMicrotask(() => {
            if (!closed && !failed) request.onEose?.()
          })
        },
        onclose: (reasons) => {
          failed = true
          if (closed) return
          request.onClose?.(reasons.map((value) => value.reason).join('; '))
        },
      },
    )
    const close = (reason?: string) => {
      if (closed) return
      closed = true
      void subscription.close(reason ?? 'attentionx live subscribe closed')
    }
    request.signal?.addEventListener(
      'abort',
      () => close('attentionx subscribe aborted'),
      { once: true },
    )
    return { close }
  }

  releaseRelay(relayUrl: string): void {
    this.#pool.close([relayUrl])
  }

  async publish(relayUrl: string, event: Event): Promise<void> {
    if (this.#mayAsk && !(await this.#mayAsk())) {
      throw new RelayUnreachableError(NOT_AGREED)
    }
    try {
      const [result] = this.#pool.publish([relayUrl], event, {
        maxWait: 3_500,
      })
      // The pool resolves, and does not reject, when it cannot connect.
      const reason = await result
      if (NO_RELAY_ANSWER.test(reason ?? '')) throw new Error(reason)
      void logRelaySuccess(relayUrl)
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : 'Relay publish failed'
      const error = NO_RELAY_ANSWER.test(message)
        ? new RelayUnreachableError(message)
        : caught
      void logRelayFailure({
        relayUrl,
        kind:
          error instanceof RelayUnreachableError || isSocketLikeError(error)
            ? 'websocket'
            : 'publish',
        message,
      })
      throw error
    }
  }
}

function abortError(): DOMException {
  return new DOMException('Operation aborted', 'AbortError')
}

interface IncomingStatement {
  d: string
  subject: { type: string; value: string }
}

/** Slot and subject of a valid trust, bind, or rating statement for x.com. */
async function validStatement(
  event: Event,
): Promise<IncomingStatement | undefined> {
  switch (event.kind) {
    case TRUST_STATEMENT_KIND: {
      const result = await validateKind37909Event(event)
      return result.valid ? result.statement : undefined
    }
    case AVATAR_TRUST_KIND:
    case BINDING_STATEMENT_KIND: {
      const result =
        event.kind === AVATAR_TRUST_KIND
          ? await validateKind37910Event(event)
          : await validateKind37911Event(event)
      if (!result.valid) return undefined
      if (!isXAccountStatement(event.tags)) return undefined
      const { d, subject } = result.statement
      return { d, subject: { type: 'i', value: subject } }
    }
    case RATING_STATEMENT_KIND: {
      const result = await validateKind37914Event(event)
      return result.valid && isXRatingStatement(event.tags)
        ? result.statement
        : undefined
    }
    default:
      return undefined
  }
}

export class RepositorySyncAdapter
  implements SyncCursorRepository, RelayEventRepository
{
  readonly #repository: AttentionXRepository
  readonly #onStored?: (record: EventRecord) => void
  readonly #isPrunedSubject?: (subject: string) => boolean
  readonly #now: () => number

  constructor(
    repository: AttentionXRepository,
    options?: {
      onStored?: (record: EventRecord) => void
      now?: () => number
      /**
       * True for subjects whose events were pruned for storage (skeleton
       * `xPosts` rows). Their events are dropped until the post is seen again,
       * so a full refresh does not refill what was pruned.
       */
      isPrunedSubject?: (subject: string) => boolean
    },
  ) {
    this.#repository = repository
    this.#onStored = options?.onStored
    this.#now = options?.now ?? Date.now
    this.#isPrunedSubject = options?.isPrunedSubject
  }

  #dropsPrunedSubject(subject: { type: string; value: string }): boolean {
    return subject.type === 'i' && this.#isPrunedSubject?.(subject.value) === true
  }

  async getCursor(
    relayUrl: string,
    scope: string,
  ): Promise<SyncCursor | undefined> {
    return (await this.getCursors(relayUrl, [scope]))[0]
  }

  async setCursor(cursor: SyncCursor): Promise<void> {
    await this.setCursors([cursor])
  }

  async getCursors(
    relayUrl: string,
    scopes: readonly string[],
  ): Promise<Array<SyncCursor | undefined>> {
    const rows = await this.#repository.getSyncCursors(relayUrl, scopes)
    return rows.map((cursor, index) =>
      cursor
        ? {
            relayUrl,
            scope: scopes[index]!,
            lastSeenCreatedAt: cursor.lastSeenCreatedAt,
            lastEoseAt: cursor.lastEoseAt ?? 0,
            retry: cursor.retry,
          }
        : undefined,
    )
  }

  async setCursors(cursors: readonly SyncCursor[]): Promise<void> {
    await this.#repository.putSyncCursors(
      cursors.map((cursor) => ({
        relayUrl: cursor.relayUrl,
        scopeHash: cursor.scope,
        lastSeenCreatedAt: cursor.lastSeenCreatedAt,
        lastEoseAt: cursor.lastEoseAt,
        retry: cursor.retry ?? { attempts: 0 },
        updatedAt: cursor.lastEoseAt || Date.now(),
      })),
    )
  }

  async ingestEvent(event: Event): Promise<EventIngestResult> {
    if (isFutureDated(event.created_at, Math.floor(this.#now() / 1_000))) {
      return 'rejected'
    }
    if (event.kind === RELAY_LIST_KIND) {
      if (!isValidRelayList(event)) return 'rejected'
      return this.#storeWinner(event, eventAddress(event.kind, event.pubkey, ''))
    }

    const statement = await validStatement(event)
    if (!statement) return 'rejected'
    if (this.#dropsPrunedSubject(statement.subject)) return 'duplicate'
    return this.#storeWinner(
      event,
      eventAddress(event.kind, event.pubkey, statement.d),
    )
  }

  /** Older than the slot winner counts as a duplicate for sync stats. */
  async #storeWinner(
    event: Event,
    addressKey: string,
  ): Promise<EventIngestResult> {
    if (await this.#repository.hasEvent(event.id)) return 'duplicate'
    const current = await this.#repository.getEventByAddressKey(addressKey)
    if (current && !isNewerAddressable(event, current)) return 'duplicate'
    const stored = await this.#repository.ingestEvent({ event })
    this.#onStored?.(stored)
    return 'stored'
  }

  async listWriteRelays(
    authors: readonly string[],
  ): Promise<ReadonlyMap<string, readonly string[]>> {
    const lists = await this.#repository.getRelayLists(authors)
    return new Map(lists.map((row) => [row.pubkey, writeRelaysFromList(row)]))
  }
}

function deliveryState(state: OutboxRelayState): RelayDeliveryState {
  if (state.status === 'published') {
    return {
      status: 'delivered',
      attempts: state.attempts,
      nextAttemptAt: state.publishedAt ?? state.lastAttemptAt ?? 0,
      lastAttemptAt: state.lastAttemptAt,
      deliveredAt: state.publishedAt,
    }
  }
  return {
    status:
      state.status === 'pending'
        ? 'pending'
        : state.status === 'exhausted'
          ? 'exhausted'
          : 'retrying',
    attempts: state.attempts,
    nextAttemptAt: state.nextAttemptAt ?? 0,
    lastAttemptAt: state.lastAttemptAt,
    lastError: state.lastError,
  }
}

export class RepositoryOutboxAdapter implements OutboxRepository {
  readonly #repository: AttentionXRepository

  constructor(repository: AttentionXRepository) {
    this.#repository = repository
  }

  async get(eventId: string): Promise<OutboxEntry | undefined> {
    const [record, event] = await Promise.all([
      this.#repository.getOutbox(eventId),
      this.#repository.getEvent(eventId),
    ])
    if (!record || !event) return undefined
    return {
      eventId,
      event,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      relays: Object.fromEntries(
        Object.entries(record.relays).map(([relayUrl, state]) => [
          relayUrl,
          deliveryState(state),
        ]),
      ),
    }
  }

  async enqueue(entry: OutboxEntry): Promise<void> {
    await this.#repository.enqueueOutbox(
      entry.eventId,
      Object.keys(entry.relays),
      entry.updatedAt,
    )
  }

  async claim(
    eventId: string,
    relayUrl: string,
    now: number,
  ): Promise<RelayDeliveryState | undefined> {
    const claimed = await this.#repository.claimOutboxRelay(
      eventId,
      relayUrl,
      now,
    )
    return claimed ? deliveryState(claimed) : undefined
  }

  async complete(
    eventId: string,
    relayUrl: string,
    expectedAttempts: number,
    state: RelayDeliveryState,
  ): Promise<'applied' | 'missing' | 'stale'> {
    switch (state.status) {
      case 'delivered':
        return this.#repository.completeOutboxRelay(
          eventId,
          relayUrl,
          expectedAttempts,
          { ok: true, publishedAt: state.deliveredAt },
          state.lastAttemptAt,
        )
      case 'exhausted':
      case 'retrying':
        return this.#repository.completeOutboxRelay(
          eventId,
          relayUrl,
          expectedAttempts,
          {
            ok: false,
            attempts: state.attempts,
            exhausted: state.status === 'exhausted',
            error: state.lastError,
            nextAttemptAt: state.nextAttemptAt,
          },
          state.lastAttemptAt,
        )
      case 'pending':
        return 'stale'
      default: {
        const _exhaustive: never = state.status
        return _exhaustive
      }
    }
  }

  async listDue(now: number, limit: number): Promise<readonly OutboxEntry[]> {
    const due = (await this.#repository.getDueOutbox(now)).slice(0, limit)
    const entries = await Promise.all(due.map(({ eventId }) => this.get(eventId)))
    return entries.filter((entry): entry is OutboxEntry => Boolean(entry))
  }
}
