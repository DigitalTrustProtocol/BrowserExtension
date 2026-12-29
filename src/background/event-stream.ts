import type { Event, Filter } from 'nostr-tools'

/** The relay's own limit for one question. */
export const QUERY_LIMIT = 500

interface Source {
  filter: Filter
  /** The relay may still have events of this second and of those before it. */
  unread: number
  done: boolean
}

/**
 * The events of one or more questions as one list, newest first, read from the relay
 * only as far as somebody asks. Nothing newer than the last one in `events` is missing.
 */
export class EventStream {
  readonly events: Event[] = []
  readonly #query: (filter: Filter) => Promise<Event[]>
  readonly #sources: Source[]
  readonly #seen = new Set<string>()
  #waiting: Event[] = []

  /** The questions together are one list: people in the network, 200 at a time, say. */
  constructor(
    query: (filter: Filter) => Promise<Event[]>,
    filters: readonly Filter[],
  ) {
    this.#query = query
    this.#sources = filters.map((filter) => ({ filter, unread: Infinity, done: false }))
  }

  /** The relay has no more. */
  get done(): boolean {
    return this.#sources.every((source) => source.done)
  }

  /** One step further back, with at most `size` events for each question. */
  async more(size: number): Promise<void> {
    // Only the questions that hold the others back.
    const edge = this.#edge()
    await Promise.all(
      this.#sources
        .filter((source) => !source.done && source.unread === edge)
        .map((source) => this.#read(source, Math.min(size, QUERY_LIMIT))),
    )
    const next = this.#edge()
    const ready = this.#waiting.filter((event) => event.created_at > next)
    this.#waiting = this.#waiting.filter((event) => event.created_at <= next)
    this.events.push(
      ...ready.sort(
        (left, right) =>
          right.created_at - left.created_at || (left.id < right.id ? -1 : 1),
      ),
    )
  }

  #edge(): number {
    return Math.max(
      -Infinity,
      ...this.#sources.filter((source) => !source.done).map((source) => source.unread),
    )
  }

  async #read(source: Source, size: number): Promise<void> {
    const events = await this.#query({
      ...source.filter,
      ...(source.unread === Infinity ? {} : { until: source.unread }),
      limit: size,
    })
    const fresh = events.filter((event) => !this.#seen.has(event.id))
    for (const event of fresh) this.#seen.add(event.id)
    this.#waiting.push(...fresh)
    if (events.length < size) {
      source.done = true
      return
    }
    const oldest = Math.min(...events.map((event) => event.created_at))
    if (fresh.length > 0) {
      // The same second again, as it may hold more.
      source.unread = oldest
    } else if (size < QUERY_LIMIT) {
      await this.#read(source, QUERY_LIMIT)
    } else {
      // More in one second than the relay gives: only somebody who floods does that.
      source.unread = oldest - 1
    }
  }
}
