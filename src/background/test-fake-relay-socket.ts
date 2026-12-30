import { matchFilters, type Event, type Filter } from 'nostr-tools'

/** A relay behind a browser socket. Nothing goes over a network. */
export const world = {
  state: 'refused' as 'refused' | 'up' | 'drops' | 'closes',
  events: [] as Event[],
  asked: [] as Filter[],
}

export class FakeSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  readyState = 0
  onopen?: () => void
  onerror?: (event: unknown) => void
  onclose?: (event: unknown) => void
  onmessage?: (event: { data: string }) => void
  constructor(url: string) {
    setTimeout(() => {
      if (world.state === 'refused' || url.includes('down.')) return this.#end()
      this.readyState = 1
      this.onopen?.()
    }, 0)
  }
  #end() {
    this.readyState = 3
    this.onerror?.({ message: 'refused' })
    this.onclose?.({ code: 1006, reason: '' })
  }
  #say(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
  send(text: string) {
    const [type, id, ...rest] = JSON.parse(text) as [string, string, ...unknown[]]
    if (type === 'EVENT') {
      const event = id as unknown as Event
      world.events.push(event)
      setTimeout(() => this.#say(['OK', event.id, true, '']), 0)
    }
    if (type !== 'REQ') return
    const filters = rest as Filter[]
    world.asked.push(...filters)
    setTimeout(() => {
      const found = world.events
        .filter((event) => matchFilters(filters, event))
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, filters[0]?.limit ?? 500)
      if (world.state === 'drops') {
        for (const event of found.slice(0, 1)) this.#say(['EVENT', id, event])
        return this.#end()
      }
      if (world.state === 'closes') return this.#say(['CLOSED', id, 'error: busy, try later'])
      for (const event of found) this.#say(['EVENT', id, event])
      this.#say(['EOSE', id])
    }, 0)
  }
  close() {
    this.readyState = 3
  }
}
