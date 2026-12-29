import type { Event, Filter } from 'nostr-tools'
import type { TrustNetwork, TrustNetworkLimits } from './trust-network'

export interface RelayQueryRequest {
  relayUrl: string
  filter: Filter
  /**
   * Implementations must await event handling and resolve only after EOSE (or
   * the equivalent completed-query signal). Reject on disconnect or timeout.
   */
  onEvent: (event: Event) => void | Promise<void>
  signal?: AbortSignal
}

export interface RelayQueryClient {
  query(request: RelayQueryRequest): Promise<void>
}

export interface RelaySubscribeRequest {
  relayUrl: string
  filter: Filter
  onEvent: (event: Event) => void | Promise<void>
  onEose?: () => void
  onClose?: (reason: string) => void
  signal?: AbortSignal
}

export interface RelaySubscription {
  close(reason?: string): void
}

export interface RelaySubscribeClient {
  subscribe(request: RelaySubscribeRequest): RelaySubscription
  /** Close the websocket after this relay leaves the active list. */
  releaseRelay?(relayUrl: string): void
}

/** The relay gave no answer: no connection, a lost socket, or a timeout. */
export class RelayUnreachableError extends Error {
  override readonly name = 'RelayUnreachableError'
}

export interface GraphFrontierReader {
  /** The people the roots reach through the claims held now, nearest first. */
  trustNetwork(
    roots: readonly string[],
    limits: TrustNetworkLimits,
    nowSeconds: number,
  ): TrustNetwork
}

export interface SyncCursorRetry {
  attempts: number
  nextRetryAt?: number
  lastError?: string
}

export interface SyncCursor {
  relayUrl: string
  scope: string
  lastSeenCreatedAt: number
  lastEoseAt: number
  retry?: SyncCursorRetry
}

export interface SyncCursorRepository {
  getCursor(relayUrl: string, scope: string): Promise<SyncCursor | undefined>
  setCursor(cursor: SyncCursor): Promise<void>
  /** Same order as `scopes`. A sync reads and writes thousands of these. */
  getCursors(
    relayUrl: string,
    scopes: readonly string[],
  ): Promise<Array<SyncCursor | undefined>>
  setCursors(cursors: readonly SyncCursor[]): Promise<void>
}

export type EventIngestResult = 'stored' | 'duplicate' | 'rejected'

export interface RelayEventRepository {
  /**
   * Validate and atomically store an event by ID. Invalid events return
   * `rejected`; an ID already in durable storage returns `duplicate`.
   */
  ingestEvent(event: Event): Promise<EventIngestResult>
  /**
   * Public relays each author writes to, from their stored kind 10002. Authors
   * without a list are left out. Absent means relay lists are not used.
   */
  listWriteRelays?(
    authors: readonly string[],
  ): Promise<ReadonlyMap<string, readonly string[]>>
}

export interface RelayProvenance {
  relayUrl: string
  eventId: string
  observedAt: number
  ingestResult: EventIngestResult
}

export interface RetryPolicy {
  maxAttempts: number
  initialDelayMs: number
  maxDelayMs: number
  multiplier: number
  jitterRatio: number
}

export interface RetryNotice {
  relayUrl: string
  scope: string
  attempt: number
  delayMs: number
  error: unknown
}

export interface Clock {
  now(): number
  sleep(milliseconds: number, signal?: AbortSignal): Promise<void>
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (milliseconds, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
        return
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, milliseconds)
      const onAbort = (): void => {
        clearTimeout(timer)
        reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    }),
}
