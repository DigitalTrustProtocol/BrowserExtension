import type { RatingQueryResult } from '../graph'
import {
  BACKGROUND_API_VERSION,
  MAX_RATING_BATCH_ITEMS,
  type QueryRatingBatchResult,
} from '../shared/contracts'
import { sendMessage } from './trust-store'
import { AskAgain } from './ask-again'
import type { TrustDescriptor } from './types'

export type RatingStoreListener = (
  result: RatingQueryResult | undefined,
  error?: string,
) => void

export type RatingStoreResolvedHook = (
  descriptor: TrustDescriptor,
  result: RatingQueryResult,
) => void

const COALESCE_MS = 40

let resolvedHook: RatingStoreResolvedHook | undefined

export function setRatingStoreResolvedHook(
  hook: RatingStoreResolvedHook | undefined,
): void {
  resolvedHook = hook
}

/**
 * Coalesces per-artifact rating lookups into batched background queries.
 */
export class RatingStore {
  readonly #cache = new Map<string, RatingQueryResult>()
  readonly #errors = new Map<string, string>()
  readonly #pending = new Map<string, TrustDescriptor>()
  readonly #inflight = new Set<string>()
  readonly #listeners = new Map<string, Set<RatingStoreListener>>()
  readonly #descriptors = new Map<string, TrustDescriptor>()
  readonly #mutations = new Set<string>()
  #flushTimer: ReturnType<typeof setTimeout> | undefined
  #flushing = false
  #graphVersion = 0
  #generation = 0
  readonly #askAgain = new AskAgain(() => {
    for (const key of this.#errors.keys()) {
      const descriptor = this.#listeners.has(key) && this.#descriptors.get(key)
      if (descriptor) this.#pending.set(key, descriptor)
    }
    if (this.#pending.size > 0) this.#scheduleFlush()
  })

  get graphVersion(): number {
    return this.#graphVersion
  }

  get(key: string): RatingQueryResult | undefined {
    return this.#cache.get(key)
  }

  getError(key: string): string | undefined {
    return this.#errors.get(key)
  }

  isLoading(key: string): boolean {
    if (this.#mutations.has(key)) return true
    if (this.#cache.has(key) || this.#errors.has(key)) return false
    return this.#pending.has(key) || this.#inflight.has(key)
  }

  /**
   * The worker is reloading this post's pruned events. The next
   * `TRUST_GRAPH_UPDATED` invalidation re-queries and clears it.
   */
  isRebuilding(key: string): boolean {
    return this.#cache.get(key)?.rebuilding === true
  }

  /** Star spinner stays on while a rating is publishing, even with cache. */
  beginMutation(key: string): void {
    if (this.#mutations.has(key)) return
    this.#mutations.add(key)
    this.#notify(key)
  }

  endMutation(key: string): void {
    if (!this.#mutations.delete(key)) return
    this.#notify(key)
  }

  subscribe(key: string, listener: RatingStoreListener): () => void {
    const listeners = this.#listeners.get(key) ?? new Set<RatingStoreListener>()
    listeners.add(listener)
    this.#listeners.set(key, listeners)
    if (this.#cache.has(key) || this.#errors.has(key) || this.isLoading(key)) {
      listener(this.#cache.get(key), this.#errors.get(key))
    }
    return () => {
      const current = this.#listeners.get(key)
      if (!current) return
      current.delete(listener)
      if (current.size === 0) this.#listeners.delete(key)
    }
  }

  request(key: string, descriptor: TrustDescriptor): void {
    this.#descriptors.set(key, descriptor)
    if (this.#cache.has(key)) {
      const result = this.#cache.get(key)
      if (result) {
        try {
          resolvedHook?.(descriptor, result)
        } catch {
          /* ignore chrome hook errors */
        }
      }
      this.#notify(key)
      return
    }
    const wasLoading = this.isLoading(key)
    this.#pending.set(key, descriptor)
    if (!wasLoading) this.#notify(key)
    this.#scheduleFlush()
  }

  invalidate(keys: Iterable<string>): void {
    for (const key of keys) {
      this.#cache.delete(key)
      this.#errors.delete(key)
      const descriptor = this.#descriptors.get(key)
      if (descriptor) this.#pending.set(key, descriptor)
      this.#notify(key)
    }
    if (this.#pending.size > 0) this.#scheduleFlush()
  }

  invalidateAll(): void {
    this.#cache.clear()
    this.#errors.clear()
    for (const key of this.#listeners.keys()) {
      const descriptor = this.#descriptors.get(key)
      if (descriptor) this.#pending.set(key, descriptor)
      this.#notify(key)
    }
    if (this.#pending.size > 0) this.#scheduleFlush()
  }

  /**
   * The viewer or the graph changed. What is on screen keeps its answer until
   * the new one is there; listeners run only when the answer changed. An
   * answer nobody shows is forgotten, so scrolling back asks again.
   */
  refreshSubscribed(): void {
    this.#generation += 1
    for (const key of [...this.#cache.keys(), ...this.#errors.keys()]) {
      if (this.#listeners.has(key)) continue
      this.#cache.delete(key)
      this.#errors.delete(key)
    }
    for (const key of this.#listeners.keys()) {
      const descriptor = this.#descriptors.get(key)
      if (descriptor) this.#pending.set(key, descriptor)
    }
    if (this.#pending.size > 0) this.#scheduleFlush()
  }

  seed(
    entries: Iterable<{
      key: string
      descriptor: TrustDescriptor
      result: RatingQueryResult
    }>,
  ): void {
    for (const entry of entries) {
      this.#descriptors.set(entry.key, entry.descriptor)
      this.#cache.set(entry.key, entry.result)
      this.#errors.delete(entry.key)
      this.#pending.delete(entry.key)
      this.#inflight.delete(entry.key)
      try {
        resolvedHook?.(entry.descriptor, entry.result)
      } catch {
        /* ignore chrome hook errors */
      }
      this.#notify(entry.key)
    }
  }

  prune(): void {
    for (const key of [...this.#descriptors.keys()]) {
      if (
        this.#listeners.has(key) ||
        this.#pending.has(key) ||
        this.#inflight.has(key) ||
        this.#mutations.has(key)
      ) {
        continue
      }
      this.#descriptors.delete(key)
      this.#cache.delete(key)
      this.#errors.delete(key)
    }
  }

  /** Bounds a long session: only what is watched survives past the limit. */
  pruneIfLarge(limit: number): void {
    if (this.#descriptors.size > limit) this.prune()
  }

  async flushNow(): Promise<void> {
    if (this.#flushTimer !== undefined) {
      clearTimeout(this.#flushTimer)
      this.#flushTimer = undefined
    }
    await this.#flush()
  }

  #scheduleFlush(): void {
    if (this.#flushTimer !== undefined) return
    this.#flushTimer = setTimeout(() => {
      this.#flushTimer = undefined
      void this.#flush()
    }, COALESCE_MS)
  }

  async #flush(): Promise<void> {
    if (this.#flushing) {
      this.#scheduleFlush()
      return
    }
    if (this.#pending.size === 0) return

    this.#flushing = true
    try {
      while (this.#pending.size > 0) {
        const batch = [...this.#pending.entries()].slice(
          0,
          MAX_RATING_BATCH_ITEMS,
        )
        for (const [key] of batch) {
          this.#pending.delete(key)
          this.#inflight.add(key)
        }
        await this.#runBatch(batch)
      }
    } finally {
      this.#flushing = false
    }
  }

  async #runBatch(batch: Array<[string, TrustDescriptor]>): Promise<void> {
    const generation = this.#generation
    try {
      const response = await sendMessage<QueryRatingBatchResult>({
        type: 'QUERY_RATING_BATCH',
        version: BACKGROUND_API_VERSION,
        items: batch.map(([key, descriptor]) => ({
          key,
          subject: descriptor.subject,
          context: descriptor.context,
        })),
      })
      this.#graphVersion = response.graphVersion
      this.#askAgain.answered()
      for (const [key, descriptor] of batch) {
        const result = response.results[key]
        const error = response.errors?.[key]
        this.#inflight.delete(key)
        // Asked before the last change, and nobody shows it: ask again later.
        if (generation !== this.#generation && !this.#listeners.has(key)) {
          continue
        }
        if (result) {
          const previous = this.#cache.get(key)
          this.#cache.set(key, result)
          this.#errors.delete(key)
          if (previous && sameRatingChrome(previous, result)) continue
          try {
            resolvedHook?.(descriptor, result)
          } catch {
            /* ignore chrome hook errors */
          }
        } else if (error) {
          this.#errors.set(key, error)
        }
        this.#notify(key)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      for (const [key] of batch) {
        this.#inflight.delete(key)
        this.#errors.set(key, message)
        this.#notify(key)
      }
      this.#askAgain.failed()
    }
  }

  #notify(key: string): void {
    const listeners = this.#listeners.get(key)
    if (!listeners) return
    const result = this.#cache.get(key)
    const error = this.#errors.get(key)
    for (const listener of listeners) listener(result, error)
  }
}

function sameRatingChrome(
  left: RatingQueryResult,
  right: RatingQueryResult,
): boolean {
  if (left.averageScore !== right.averageScore) return false
  if (left.claimCount !== right.claimCount) return false
  if (left.degree !== right.degree) return false
  if ((left.rebuilding === true) !== (right.rebuilding === true)) return false
  if (left.followTrustThreshold !== right.followTrustThreshold) return false
  if (left.followTrustRed !== right.followTrustRed) return false
  if (left.own?.score !== right.own?.score) return false
  if (left.claims.length !== right.claims.length) return false
  for (let index = 0; index < left.claims.length; index += 1) {
    const a = left.claims[index]
    const b = right.claims[index]
    if (a?.score !== b?.score || a?.author !== b?.author) return false
  }
  return true
}

export const ratingStore = new RatingStore()
