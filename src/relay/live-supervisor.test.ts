import { describe, expect, it, vi } from 'vitest'
import type { Event } from 'nostr-tools'
import { LiveSyncSupervisor } from './live-supervisor'
import { globalKindSyncScope } from './filters'
import type {
  EventIngestResult,
  RelaySubscribeClient,
  RelaySubscribeRequest,
  SyncCursor,
  SyncCursorRepository,
} from './types'

const relay = 'wss://relay.example'
const author = 'a'.repeat(64)

class MemoryCursors implements SyncCursorRepository {
  readonly values = new Map<string, SyncCursor>()

  async getCursor(relayUrl: string, scope: string) {
    return this.values.get(`${relayUrl}|${scope}`)
  }

  async setCursor(cursor: SyncCursor) {
    this.values.set(`${cursor.relayUrl}|${cursor.scope}`, cursor)
  }

  async getCursors(relayUrl: string, scopes: readonly string[]) {
    return scopes.map((scope) => this.values.get(`${relayUrl}|${scope}`))
  }

  async setCursors(cursors: readonly SyncCursor[]) {
    for (const cursor of cursors) await this.setCursor(cursor)
  }
}

function makeClient(onSubscribe?: (request: RelaySubscribeRequest) => void) {
  const subs: RelaySubscribeRequest[] = []
  const client: RelaySubscribeClient = {
    subscribe(request) {
      subs.push(request)
      onSubscribe?.(request)
      queueMicrotask(() => request.onEose?.())
      return {
        close: () => undefined,
      }
    },
  }
  return { client, subs }
}

describe('LiveSyncSupervisor', () => {
  it('keeps frontier subscriptions open after EOSE and checkpoints', async () => {
    const cursors = new MemoryCursors()
    const { client, subs } = makeClient()
    const ingest = vi.fn(async (): Promise<EventIngestResult> => 'stored')
    const statuses: string[] = []
    const supervisor = new LiveSyncSupervisor({
      client: { query: async () => undefined, ...client },
      cursors,
      ingest,
      onStatus: (state) => statuses.push(state),
      clock: { now: () => 200_000, sleep: async () => undefined },
    })

    await supervisor.start({
      relayUrls: [relay],
      mode: 'frontier',
      authors: [author],
      scope: 'attentionx-wot-v1',
      overlapSeconds: 60,
    })

    expect(statuses).toEqual(['stopped', 'connecting', 'live'])
    expect(subs.length).toBe(4)
    expect(subs.every((sub) => sub.filter.authors?.includes(author))).toBe(true)
    await Promise.resolve()
    expect(
      [...cursors.values.values()].some((cursor) => cursor.lastEoseAt === 200_000),
    ).toBe(true)
    supervisor.stop()
  })

  it('opens subscriptions for a new relay and releases a removed one', async () => {
    const closed: string[] = []
    const released: string[] = []
    const subs: RelaySubscribeRequest[] = []
    const client: RelaySubscribeClient = {
      subscribe(request) {
        subs.push(request)
        return { close: () => closed.push(request.relayUrl) }
      },
      releaseRelay(relayUrl) {
        released.push(relayUrl)
      },
    }
    const statuses: string[] = []
    const supervisor = new LiveSyncSupervisor({
      client: { query: async () => undefined, ...client },
      cursors: new MemoryCursors(),
      ingest: async () => 'stored',
      onStatus: (state) => statuses.push(state),
      clock: { now: () => 1_700_000_000_000, sleep: async () => undefined },
    })
    const oldRelay = 'wss://old.example'
    const newRelay = 'wss://new.example'

    await supervisor.start({
      relayUrls: [oldRelay],
      mode: 'global',
      scope: 'attentionx-wot-v1',
      overlapSeconds: 60,
    })
    const opened = subs.length
    await supervisor.replaceRelays([newRelay])

    expect(closed).toEqual(Array.from({ length: opened }, () => oldRelay))
    expect(released).toEqual([oldRelay])
    expect(subs.filter((sub) => sub.relayUrl === newRelay)).toHaveLength(4)
    expect(statuses.at(-1)).toBe('live')

    await supervisor.replaceRelays([newRelay])
    expect(released).toEqual([oldRelay])
    supervisor.stop()
  })

  it('starts global kinds at now minus overlap without authors', async () => {
    const { client, subs } = makeClient()
    const supervisor = new LiveSyncSupervisor({
      client: { query: async () => undefined, ...client },
      cursors: new MemoryCursors(),
      ingest: async () => 'stored',
      clock: { now: () => 1_700_000_000_000, sleep: async () => undefined },
    })

    await supervisor.start({
      relayUrls: [relay],
      mode: 'global',
      scope: 'attentionx-wot-v1',
      overlapSeconds: 60,
    })

    expect(subs.map((sub) => sub.filter.kinds?.[0]).sort()).toEqual([
      37909, 37910, 37911, 37914,
    ])
    expect(subs.every((sub) => !sub.filter.authors)).toBe(true)
    expect(subs.find((sub) => sub.filter.kinds?.[0] === 37909)?.filter['#s']).toBeUndefined()
    expect(subs.find((sub) => sub.filter.kinds?.[0] === 37910)?.filter['#s']).toEqual([
      'x.com',
    ])
    expect(subs.find((sub) => sub.filter.kinds?.[0] === 37914)?.filter['#s']).toEqual([
      'x.com',
    ])
    const since = subs[0]?.filter.since
    expect(since).toBe(1_700_000_000 - 60)
    expect(globalKindSyncScope('attentionx-wot-v1', 37909)).toBe(
      'attentionx-wot-v1:kind:37909:global',
    )
    supervisor.stop()
  })

  it('reconnects from the durable high-water cursor', async () => {
    const cursors = new MemoryCursors()
    const scope = globalKindSyncScope('attentionx-wot-v1', 37909)
    cursors.values.set(`${relay}|${scope}`, {
      relayUrl: relay,
      scope,
      lastSeenCreatedAt: 1_234,
      lastEoseAt: 1,
    })
    const { client, subs } = makeClient()
    const supervisor = new LiveSyncSupervisor({
      client: { query: async () => undefined, ...client },
      cursors,
      ingest: async () => 'stored',
      clock: { now: () => 2_000_000, sleep: async () => undefined },
    })

    await supervisor.start({
      relayUrls: [relay],
      mode: 'global',
      scope: 'attentionx-wot-v1',
      overlapSeconds: 10,
    })

    const trust = subs.find((sub) => sub.filter.kinds?.[0] === 37909)
    expect(trust?.filter.since).toBe(1_224)
    supervisor.stop()
  })

  it('does not let an event from the future move the cursor past now', async () => {
    const cursors = new MemoryCursors()
    const { client, subs } = makeClient((request) => {
      void request.onEvent({
        id: '1'.repeat(64),
        pubkey: author,
        created_at: 4_000_000_000,
        kind: 37909,
        tags: [],
        content: '',
        sig: '2'.repeat(128),
      })
    })
    const supervisor = new LiveSyncSupervisor({
      client: { query: async () => undefined, ...client },
      cursors,
      ingest: async () => 'rejected',
      clock: { now: () => 2_000_000, sleep: async () => undefined },
    })
    const options = {
      relayUrls: [relay],
      mode: 'global' as const,
      scope: 'attentionx-wot-v1',
      overlapSeconds: 10,
    }
    await supervisor.start(options)
    await vi.waitFor(() => expect(cursors.values.size).toBe(4))
    expect([...cursors.values.values()].map((row) => row.lastSeenCreatedAt)).toEqual([
      2_000, 2_000, 2_000, 2_000,
    ])
    await supervisor.start(options)
    expect(subs.at(-1)?.filter.since).toBe(1_990)
    supervisor.stop()
  })

  it('stays partial when the client cannot subscribe', async () => {
    const statuses: string[] = []
    const supervisor = new LiveSyncSupervisor({
      client: { query: async () => undefined },
      cursors: new MemoryCursors(),
      ingest: async () => 'stored',
      onStatus: (state) => statuses.push(state),
    })

    await supervisor.start({
      relayUrls: [relay],
      mode: 'global',
      scope: 'attentionx-wot-v1',
      overlapSeconds: 60,
    })

    expect(statuses).toEqual(['stopped', 'connecting', 'partial'])
    supervisor.stop()
  })

  const makeEvent = (index: number, createdAt = index): Event => ({
    id: String(index).padStart(64, '0'),
    pubkey: author,
    created_at: createdAt,
    kind: 37909,
    tags: [],
    content: '',
    sig: 's'.repeat(128),
  })

  it('finishes a backlog in one pass and moves the cursor after it is stored', async () => {
    const cursors = new MemoryCursors()
    const subs: RelaySubscribeRequest[] = []
    const stored: string[] = []
    const cursorAtStore: Array<SyncCursor | undefined> = []
    const scope = globalKindSyncScope('attentionx-wot-v1', 37909)
    const supervisor = new LiveSyncSupervisor({
      client: {
        query: async () => undefined,
        subscribe(request) {
          subs.push(request)
          if (request.filter.kinds?.[0] === 37909) {
            // Relays send the newest first.
            for (let index = 250; index > 0; index -= 1) {
              void request.onEvent(makeEvent(index))
            }
          }
          request.onEose?.()
          return { close: () => undefined }
        },
      },
      cursors,
      ingest: async (event) => {
        await Promise.resolve()
        stored.push(event.id)
        cursorAtStore.push(cursors.values.get(`${relay}|${scope}`))
        return 'stored'
      },
      clock: { now: () => 1_000_000, sleep: async () => undefined },
    })
    await supervisor.start({
      relayUrls: [relay],
      mode: 'global',
      scope: 'attentionx-wot-v1',
      overlapSeconds: 10,
    })
    await vi.waitFor(() =>
      expect(cursors.values.get(`${relay}|${scope}`)?.lastSeenCreatedAt).toBe(250),
    )
    expect(new Set(stored).size).toBe(250)
    expect(stored).toHaveLength(250)
    expect(subs).toHaveLength(4)
    expect(cursorAtStore.every((cursor) => cursor === undefined)).toBe(true)
    supervisor.stop()
  })

  it('does not move the cursor past an event that could not be stored', async () => {
    const cursors = new MemoryCursors()
    const supervisor = new LiveSyncSupervisor({
      client: {
        query: async () => undefined,
        subscribe(request) {
          if (request.filter.kinds?.[0] === 37909) {
            void request.onEvent(makeEvent(2))
            void request.onEvent(makeEvent(1))
          }
          request.onEose?.()
          return { close: () => undefined }
        },
      },
      cursors,
      ingest: async (event) => {
        if (event.created_at === 1) throw new Error('disk full')
        return 'stored'
      },
      clock: { now: () => 1_000_000, sleep: async () => undefined },
    })
    await supervisor.start({
      relayUrls: [relay],
      mode: 'global',
      scope: 'attentionx-wot-v1',
      overlapSeconds: 10,
    })
    await vi.waitFor(() => expect(cursors.values.size).toBe(3))
    expect(
      cursors.values.get(`${relay}|${globalKindSyncScope('attentionx-wot-v1', 37909)}`),
    ).toBeUndefined()
    supervisor.stop()
  })

  it('waits for every author batch before it moves the shared cursor', async () => {
    const cursors = new MemoryCursors()
    const subs: RelaySubscribeRequest[] = []
    const supervisor = new LiveSyncSupervisor({
      client: {
        query: async () => undefined,
        subscribe(request) {
          subs.push(request)
          return { close: () => undefined }
        },
      },
      cursors,
      ingest: async () => 'stored',
      clock: { now: () => 1_000_000, sleep: async () => undefined },
    })
    await supervisor.start({
      relayUrls: [relay],
      mode: 'frontier',
      authors: Array.from({ length: 201 }, (_, index) =>
        index.toString(16).padStart(64, '0'),
      ),
      scope: 'attentionx-wot-v1',
      overlapSeconds: 10,
    })
    const trust = subs.filter((sub) => sub.filter.kinds?.[0] === 37909)
    expect(trust).toHaveLength(2)
    trust[0]!.onEose?.()
    trust[0]!.onEose?.()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(cursors.values.size).toBe(0)
    trust[1]!.onEose?.()
    await vi.waitFor(() => expect(cursors.values.size).toBe(1))
    supervisor.stop()
  })

  it('keeps a large network within the subscriptions a relay accepts', async () => {
    const { client, subs } = makeClient()
    const authors = Array.from({ length: 5_000 }, (_, index) =>
      index.toString(16).padStart(64, '0'),
    )
    const supervisor = new LiveSyncSupervisor({
      client: { query: async () => undefined, ...client },
      cursors: new MemoryCursors(),
      ingest: async () => 'stored',
      clock: { now: () => 1_000_000, sleep: async () => undefined },
    })
    await supervisor.start({
      relayUrls: [relay],
      mode: 'frontier',
      authors,
      scope: 'attentionx-wot-v1',
      overlapSeconds: 10,
    })
    expect(subs).toHaveLength(16)
    expect(new Set(subs.flatMap((sub) => sub.filter.authors))).toEqual(
      new Set(authors),
    )
    supervisor.stop()
  })

  it('does not reach back to the last claim of whoever was quiet longest', async () => {
    const cursors = new MemoryCursors()
    const now = 100 * 24 * 60 * 60
    for (const [pubkey, lastSeenCreatedAt] of [
      [author, 1_000],
      ['b'.repeat(64), now - 60],
    ] as const) {
      await cursors.setCursor({
        relayUrl: relay,
        scope: `attentionx-wot-v1:kind:37909:author:${pubkey}`,
        lastSeenCreatedAt,
        lastEoseAt: now * 1_000,
      })
    }
    const { client, subs } = makeClient()
    const supervisor = new LiveSyncSupervisor({
      client: { query: async () => undefined, ...client },
      cursors,
      ingest: async () => 'stored',
      clock: { now: () => now * 1_000, sleep: async () => undefined },
    })
    await supervisor.start({
      relayUrls: [relay],
      mode: 'frontier',
      authors: [author, 'b'.repeat(64)],
      scope: 'attentionx-wot-v1',
      overlapSeconds: 10,
    })
    const trust = subs.find((sub) => sub.filter.kinds?.[0] === 37909)
    expect(trust?.filter.since).toBe(now - 2 * 24 * 60 * 60)
    supervisor.stop()
  })

  it('reopens only the closed relay, later each time, and tells when it is back', async () => {
    vi.useFakeTimers()
    try {
      const good = 'wss://good.example'
      const dead = 'wss://dead.example'
      let deadIsUp = false
      const opened = new Map<string, number>()
      const statuses: string[] = []
      const supervisor = new LiveSyncSupervisor({
        client: {
          query: async () => undefined,
          subscribe(request) {
            opened.set(request.relayUrl, (opened.get(request.relayUrl) ?? 0) + 1)
            const down = request.relayUrl === dead && !deadIsUp
            queueMicrotask(() =>
              down ? request.onClose?.('connection failed') : request.onEose?.(),
            )
            return { close: () => undefined }
          },
        },
        cursors: new MemoryCursors(),
        ingest: async () => 'stored',
        onStatus: (state) => statuses.push(state),
      })
      await supervisor.start({
        relayUrls: [good, dead],
        mode: 'global',
        scope: 'attentionx-wot-v1',
        overlapSeconds: 10,
      })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(opened.get(good)).toBe(4)
      // 4 kinds; 1 s, 2 s, 4 s, ... gives about six tries in a minute.
      expect(opened.get(dead)! / 4).toBeGreaterThan(3)
      expect(opened.get(dead)! / 4).toBeLessThan(9)
      expect(statuses.at(-1)).toBe('partial')

      deadIsUp = true
      await vi.advanceTimersByTimeAsync(6 * 60_000)
      expect(statuses.at(-1)).toBe('live')
      const settled = opened.get(dead)
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(opened.get(dead)).toBe(settled)
      expect(opened.get(good)).toBe(4)
      supervisor.stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not reopen a relay after stop', async () => {
    vi.useFakeTimers()
    try {
      let opened = 0
      const supervisor = new LiveSyncSupervisor({
        client: {
          query: async () => undefined,
          subscribe(request) {
            opened += 1
            queueMicrotask(() => request.onClose?.('connection failed'))
            return { close: () => undefined }
          },
        },
        cursors: new MemoryCursors(),
        ingest: async () => 'stored',
      })
      await supervisor.start({
        relayUrls: [relay],
        mode: 'global',
        scope: 'attentionx-wot-v1',
        overlapSeconds: 10,
      })
      await vi.advanceTimersByTimeAsync(0)
      supervisor.stop()
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(opened).toBe(4)
    } finally {
      vi.useRealTimers()
    }
  })
})
