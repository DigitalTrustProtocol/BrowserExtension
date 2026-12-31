import type { Event, Filter } from 'nostr-tools'
import { describe, expect, it, vi } from 'vitest'
import { activePositivePubkeyEdges } from './graph'
import {
  authorSyncScope,
  RelaySynchronizer,
  type GraphSyncLimits,
  type RelaySynchronizerDependencies,
} from './synchronizer'
import {
  buildAuthorRatingSyncFilter,
  buildAuthorTrustSyncFilter,
  buildXAccountTrustDiscoveryFilter,
} from './filters'
import { walkTrustNetwork, type TrustNetworkLimits } from './trust-network'
import type {
  Clock,
  EventIngestResult,
  GraphFrontierReader,
  RelayEventRepository,
  RelayQueryClient,
  SyncCursor,
  SyncCursorRepository,
} from './types'

const relay = 'wss://relay.example'
const root = 'a'.repeat(64)
const childOne = 'b'.repeat(64)
const childTwo = 'c'.repeat(64)
const grandchild = 'd'.repeat(64)

const clock: Clock = {
  now: () => 200_000,
  sleep: async () => undefined,
}

const VALID_D = 'f'.repeat(64)

function event(input: {
  id: string
  author?: string
  createdAt: number
  target?: string
  value?: '1' | '0' | '-1' | ''
  d?: string
}): Event {
  return {
    id: input.id.repeat(64),
    pubkey: input.author ?? root,
    created_at: input.createdAt,
    kind: 37909,
    tags: [
      ['d', input.d ?? VALID_D],
      input.target
        ? ['p', input.target]
        : ['i', `user:id:${input.id.padStart(8, '0')}`],
      ['s', input.target ? '*' : 'x.com'],
      ['v', input.value ?? '1'],
    ],
    content: '',
    sig: input.id.repeat(128),
  }
}

class MemoryEvents implements RelayEventRepository, GraphFrontierReader {
  readonly stored = new Map<string, Event>()
  unconfirmed: (authors: readonly string[]) => string[] = () => []

  async ingestEvent(value: Event): Promise<EventIngestResult> {
    if (this.stored.has(value.id)) {
      return 'duplicate'
    }
    this.stored.set(value.id, value)
    return 'stored'
  }

  by(author: string): Event[] {
    return [...this.stored.values()].filter((value) => value.pubkey === author)
  }

  trustNetwork(
    roots: readonly string[],
    limits: TrustNetworkLimits,
    nowSeconds: number,
  ) {
    const network = walkTrustNetwork(roots, limits, {
      trustedBy: (author) =>
        activePositivePubkeyEdges(
          this.by(author).filter((value) => value.kind === 37909),
          nowSeconds,
        ),
      claimsBy: (author) => this.by(author).length,
    })
    return { ...network, unconfirmed: this.unconfirmed(network.authors) }
  }
}

class MemoryCursors implements SyncCursorRepository {
  readonly values = new Map<string, SyncCursor>()
  readonly setCursor = vi.fn(async (cursor: SyncCursor) => {
    this.values.set(`${cursor.relayUrl}|${cursor.scope}`, cursor)
  })

  async getCursor(
    relayUrl: string,
    scope: string,
  ): Promise<SyncCursor | undefined> {
    return this.values.get(`${relayUrl}|${scope}`)
  }

  async getCursors(relayUrl: string, scopes: readonly string[]) {
    return scopes.map((scope) => this.values.get(`${relayUrl}|${scope}`))
  }

  async setCursors(cursors: readonly SyncCursor[]) {
    for (const cursor of cursors) await this.setCursor(cursor)
  }
}

function synchronizer(
  dependencies: Omit<RelaySynchronizerDependencies, 'frontier' | 'events'> & {
    events: MemoryEvents
  },
): RelaySynchronizer {
  return new RelaySynchronizer({
    ...dependencies,
    frontier: dependencies.events,
  })
}

const oneAuthorLimits: GraphSyncLimits = {
  maxDepth: 0,
  maxTotalAuthors: 10,
  maxEvents: 20,
}

describe('RelaySynchronizer', () => {
  it('queries a per-relay author cursor with overlap', async () => {
    const cursors = new MemoryCursors()
    const scope = authorSyncScope('trust', root)
    cursors.values.set(`${relay}|${scope}`, {
      relayUrl: relay,
      scope,
      lastSeenCreatedAt: 100,
      lastEoseAt: 1,
    })
    const incoming = event({ id: '1', createdAt: 105 })
    const client: RelayQueryClient = {
      query: vi.fn(async (request) => {
        if (request.filter.kinds?.[0] !== 37909) return
        expect(request.filter).toEqual({
          ...buildAuthorTrustSyncFilter(root, 90),
          limit: 200,
        })
        await request.onEvent(incoming)
      }),
    }

    await synchronizer({
      client,
      cursors,
      events: new MemoryEvents(),
      clock,
    }).synchronize({
      relayUrls: [relay],
      rootPubkeys: [root],
      scope: 'trust',
      overlapSeconds: 10,
      limits: oneAuthorLimits,
    })

    expect(cursors.values.get(`${relay}|${scope}`)).toMatchObject({
      lastSeenCreatedAt: 105,
      lastEoseAt: 200_000,
    })
  })

  it('forces one full refresh after crossing a durable refresh slot', async () => {
    const cursors = new MemoryCursors()
    const scope = authorSyncScope('trust', root)
    cursors.values.set(`${relay}|${scope}`, {
      relayUrl: relay,
      scope,
      lastSeenCreatedAt: 100,
      lastEoseAt: 1,
    })
    const nextWeekClock: Clock = {
      now: () => 7 * 24 * 60 * 60 * 1_000 + 1,
      sleep: async () => undefined,
    }
    const client: RelayQueryClient = {
      query: vi.fn(async (request) => {
        expect(request.filter.since).toBeUndefined()
      }),
    }

    await synchronizer({
      client,
      cursors,
      events: new MemoryEvents(),
      clock: nextWeekClock,
    }).synchronize({
      relayUrls: [relay],
      rootPubkeys: [root],
      scope: 'trust',
      overlapSeconds: 10,
      limits: oneAuthorLimits,
    })

    expect(cursors.values.get(`${relay}|${scope}`)?.lastEoseAt).toBe(
      nextWeekClock.now(),
    )
  })

  it('does not advance a cursor when the query fails before EOSE', async () => {
    const cursors = new MemoryCursors()
    const scope = authorSyncScope('trust', root)
    const original: SyncCursor = {
      relayUrl: relay,
      scope,
      lastSeenCreatedAt: 100,
      lastEoseAt: 1,
    }
    cursors.values.set(`${relay}|${scope}`, original)
    const client: RelayQueryClient = {
      query: async (request) => {
        await request.onEvent(event({ id: '2', createdAt: 110 }))
        throw new Error('disconnected before EOSE')
      },
    }

    const result = await synchronizer({
      client,
      cursors,
      events: new MemoryEvents(),
      clock,
    }).synchronize({
      relayUrls: [relay],
      rootPubkeys: [root],
      scope: 'trust',
      overlapSeconds: 10,
      limits: oneAuthorLimits,
      retryPolicy: {
        maxAttempts: 1,
        initialDelayMs: 0,
        maxDelayMs: 0,
        multiplier: 1,
        jitterRatio: 0,
      },
    })

    expect(result.queries[0]).toMatchObject({
      completed: false,
      attempts: 1,
    })
    expect(cursors.setCursor).toHaveBeenCalledWith(
      expect.objectContaining({
        lastSeenCreatedAt: 100,
        retry: expect.objectContaining({ attempts: 1 }),
      }),
    )
    expect(cursors.values.get(`${relay}|${scope}`)?.lastSeenCreatedAt).toBe(100)
  })

  it('deduplicates event IDs while reporting every relay provenance', async () => {
    const duplicate = event({ id: '3', createdAt: 120 })
    const provenance = vi.fn()
    const events = new MemoryEvents()
    const client: RelayQueryClient = {
      query: async (request) => {
        if (request.filter.kinds?.[0] !== 37909) return
        await request.onEvent(duplicate)
      },
    }

    const result = await synchronizer({
      client,
      cursors: new MemoryCursors(),
      events,
      onProvenance: provenance,
      clock,
    }).synchronize({
      relayUrls: [relay, 'wss://second.example'],
      rootPubkeys: [root],
      scope: 'trust',
      overlapSeconds: 10,
      limits: oneAuthorLimits,
    })

    expect(result).toMatchObject({
      eventsProcessed: 1,
      eventsStored: 1,
      duplicates: 1,
    })
    expect(events.stored).toHaveLength(1)
    expect(provenance).toHaveBeenCalledTimes(2)
  })

  it('follows only active positive edges as far as the limits allow', async () => {
    const byAuthor = new Map<string, Event[]>([
      [
        root,
        [
          event({
            id: '4',
            createdAt: 100,
            target: childOne,
            d: 'a'.repeat(64),
          }),
          event({
            id: '5',
            createdAt: 100,
            target: childTwo,
            d: 'b'.repeat(64),
          }),
        ],
      ],
      [
        childOne,
        [
          event({
            id: '6',
            author: childOne,
            createdAt: 100,
            target: grandchild,
          }),
        ],
      ],
    ])
    const queriedAuthors: string[] = []
    const client: RelayQueryClient = {
      query: async (request) => {
        if (request.filter.kinds?.[0] !== 37909) return
        for (const author of request.filter.authors ?? []) {
          queriedAuthors.push(author)
          for (const value of byAuthor.get(author) ?? []) {
            await request.onEvent(value)
          }
        }
      },
    }

    const result = await synchronizer({
      client,
      cursors: new MemoryCursors(),
      events: new MemoryEvents(),
      clock,
    }).synchronize({
      relayUrls: [relay],
      rootPubkeys: [root],
      scope: 'trust',
      overlapSeconds: 10,
      limits: {
        maxDepth: 1,
        maxTotalAuthors: 1,
        maxEvents: 20,
      },
    })

    // Both are trusted directly, so a limit of one does not leave one out.
    expect(queriedAuthors).toEqual([root, childOne, childTwo])
    expect(result.authors).toEqual([root, childOne, childTwo])
    expect(result.truncated).toBe(true)
    expect(result.truncationReasons).toEqual(['maxDepth'])
  })

  /** A relay that holds these claims and answers filters like a real one. */
  function relayWith(claims: readonly Event[], mostPerAnswer = 500) {
    const newestFirst = [...claims].sort((a, b) => b.created_at - a.created_at)
    const filters: Filter[] = []
    const client: RelayQueryClient = {
      query: async ({ filter, onEvent }) => {
        filters.push(filter)
        const answer = newestFirst
          .filter(
            (claim) =>
              filter.kinds?.includes(claim.kind) &&
              filter.authors?.includes(claim.pubkey) &&
              claim.created_at >= (filter.since ?? 0) &&
              claim.created_at <= (filter.until ?? Infinity),
          )
          .slice(0, Math.min(filter.limit ?? Infinity, mostPerAnswer))
        for (const claim of answer) await onEvent(claim)
      },
    }
    return { client, filters }
  }

  const person = (index: number) => index.toString(16).padStart(64, '0')
  let serial = 0
  const claim = (author: string, createdAt: number, target?: string): Event => {
    serial += 1
    const id = serial.toString(16).padStart(64, '0')
    return {
      ...event({ id: '1', author, createdAt, target, d: id }),
      id,
    }
  }
  const people = (from: number, count: number) =>
    Array.from({ length: count }, (_, index) => person(from + index))

  const run = (
    client: RelayQueryClient,
    limits: Partial<GraphSyncLimits>,
    given: {
      events?: MemoryEvents
      cursors?: MemoryCursors
      clock?: Clock
      relayUrls?: string[]
      alreadyPulled?: ReadonlySet<string>
      keepAllAuthors?: ReadonlySet<string>
      onProgress?: () => void
    } = {},
  ) => {
    const events = given.events ?? new MemoryEvents()
    return synchronizer({
      client,
      cursors: given.cursors ?? new MemoryCursors(),
      events,
      clock: given.clock ?? clock,
    })
      .synchronize({
        relayUrls: given.relayUrls ?? [relay],
        rootPubkeys: [root],
        scope: 'trust',
        overlapSeconds: 10,
        limits: { maxDepth: 3, maxTotalAuthors: 100, maxEvents: 10_000, ...limits },
        alreadyPulled: given.alreadyPulled,
        keepAllAuthors: given.keepAllAuthors,
        onProgress: given.onProgress,
        retryPolicy: {
          maxAttempts: 1,
          initialDelayMs: 0,
          maxDelayMs: 0,
          multiplier: 1,
          jitterRatio: 0,
        },
      })
      .then((result) => ({ result, events }))
  }

  it('reads everyone the user trusts directly, then the best known of the rest', async () => {
    const direct = people(1_000, 300)
    const far = people(1, 50)
    const { client } = relayWith([
      ...direct.map((target) => claim(root, 50, target)),
      // Everyone far away is trusted by one, the last three of them by more.
      ...far.map((target) => claim(direct[0]!, 50, target)),
      ...far.slice(-3).map((target) => claim(direct[1]!, 50, target)),
    ])
    const { result } = await run(client, { maxTotalAuthors: 302 })
    const read = new Set(result.authors)
    expect(direct.every((pubkey) => read.has(pubkey))).toBe(true)
    expect(result.authors.slice(-2)).toEqual(far.slice(-3, -1))
    expect(result.authors).toHaveLength(303)
    expect(result.truncationReasons).toEqual(['maxTotalAuthors'])
    expect(result.complete).toBe(true)
  })

  it('reads everything the nearer people say before it asks about anyone farther', async () => {
    const { client, filters } = relayWith([
      claim(root, 50, childOne),
      claim(childOne, 50, grandchild),
    ])
    await run(client, {})
    expect(
      filters
        .filter((filter) => filter.kinds?.[0] !== 10002)
        .map((filter) => [filter.kinds?.[0], filter.authors?.[0]]),
    ).toEqual(
      [root, childOne, grandchild].flatMap((author) =>
        [37909, 37910, 37911, 37914].map((kind) => [kind, author]),
      ),
    )
  })

  it('asks the people one step beyond only which account is theirs', async () => {
    const mine = { ...claim(grandchild, 50), kind: 37911 }
    const { client, filters } = relayWith([
      claim(root, 50, childOne),
      claim(childOne, 50, grandchild),
      claim(grandchild, 50, person(9)),
      mine,
    ])
    const { result, events } = await run(client, { maxDepth: 1 })
    const asked = (author: string) =>
      filters.filter((filter) => filter.authors?.includes(author)).flatMap((filter) => filter.kinds)
    expect(asked(grandchild)).toEqual([37911])
    expect(asked(person(9))).toEqual([])
    expect(events.by(grandchild)).toEqual([mine])
    expect(result.authors).toEqual([root, childOne])
  })

  it('stops adding people when their claims reach the limit', async () => {
    const far = people(1, 400)
    const { client } = relayWith([
      claim(root, 50, childOne),
      ...far.map((target) => claim(childOne, 50, target)),
      ...far.flatMap((author) => [claim(author, 51), claim(author, 52)]),
    ])
    const cursors = new MemoryCursors()
    const events = new MemoryEvents()
    const limits = { maxTotalAuthors: 1_000, maxEvents: 600 }
    const first = await run(client, limits, { cursors, events })
    expect(first.result.truncationReasons).toEqual(['maxEvents'])
    expect(first.result.complete).toBe(true)
    // 401 claims by the user and one friend, and room for about 200 more.
    expect(events.stored.size).toBe(600)
    const again = await run(client, limits, { cursors, events })
    expect(events.stored.size).toBeLessThanOrEqual(660)
    // The second group of 200 is never asked for: the first fills the limit.
    expect(again.result.authors.length).toBeLessThanOrEqual(202)
  })

  it('does not let one person use up the room of the others', async () => {
    const flood = person(1)
    const { client } = relayWith([
      claim(root, 50, flood),
      claim(root, 50, person(2)),
      ...Array.from({ length: 2_600 }, (_, index) => claim(flood, 1_000 + index)),
      claim(person(2), 60),
    ])
    const { events } = await run(client, {})
    expect(events.by(flood).length).toBe(2_000)
    expect(events.by(person(2))).toHaveLength(1)
    // Unless the user wants all of it.
    const all = await run(client, {}, { keepAllAuthors: new Set([flood]) })
    expect(all.events.by(flood)).toHaveLength(2_600)
  })

  it('reads all of a relay that gives fewer claims than it was asked for', async () => {
    const claims = Array.from({ length: 350 }, (_, index) => claim(root, 1_000 + index))
    const { client } = relayWith(claims, 100)
    const { result, events } = await run(client, { maxDepth: 0 })
    expect(events.stored.size).toBe(350)
    expect(result.complete).toBe(true)
  })

  it('goes past a second with more claims than a page or an answer holds', async () => {
    const busy = person(1)
    const { client } = relayWith([
      claim(root, 50, busy),
      claim(root, 50, person(2)),
      ...Array.from({ length: 700 }, () => claim(busy, 1_000)),
      claim(person(2), 60),
    ])
    const { result, events } = await run(client, {})
    // 500 is the most this relay gives in one answer.
    expect(events.by(busy)).toHaveLength(500)
    expect(events.by(person(2))).toHaveLength(1)
    expect(result.complete).toBe(true)
  })

  it('asks only for new claims once everything is read, and a newcomer apart', async () => {
    const day = 24 * 60 * 60
    const now = 1_000 * day
    const cursors = new MemoryCursors()
    const events = new MemoryEvents()
    const claims = [
      claim(root, now - 10, childOne),
      // Quiet for years: must not make the question reach back that far.
      claim(childOne, 100),
      claim(childTwo, 100),
    ]
    const at = (seconds: number): Clock => ({ ...clock, now: () => seconds * 1_000 })
    await run(relayWith(claims).client, {}, { cursors, events, clock: at(now) })
    claims.push(claim(root, now + 5, childTwo))
    const { client, filters } = relayWith(claims)
    const { result } = await run(client, {}, { cursors, events, clock: at(now + 60) })
    expect(result.eventsStored).toBe(2)
    const trust = filters
      .filter((filter) => filter.kinds?.[0] === 37909)
      .map(({ authors, since }) => ({ authors, since }))
    expect(trust).toEqual([
      { authors: [root], since: now - 20 },
      { authors: [childTwo], since: undefined },
      { authors: [childOne], since: now - 2 * day },
    ])
  })

  it('reads a new person who joins people it knows, without reading those again', async () => {
    const { client, filters } = relayWith([
      claim(root, 50, childOne),
      claim(root, 50, childTwo),
      claim(childTwo, 50, grandchild),
    ])
    const events = new MemoryEvents()
    for (const target of [childOne, childTwo]) {
      await events.ingestEvent(claim(root, 50, target))
    }
    const { result } = await run(client, {}, {
      events,
      alreadyPulled: new Set([root, childOne]),
    })
    expect(result.authors).toEqual([childTwo, grandchild])
    expect(filters.flatMap((filter) => filter.authors)).not.toContain(childOne)
  })

  it('asks the key in a trusted bio for its claim, then goes on with the new people', async () => {
    const binding: Event = {
      ...claim(childTwo, 60),
      id: '7'.repeat(64),
      kind: 37911,
      tags: [['d', VALID_D], ['i', 'user:id:7'], ['s', 'x.com'], ['p', childTwo], ['v', '1']],
    }
    const { client, filters } = relayWith([
      claim(root, 50, childOne),
      binding,
      claim(childTwo, 50, grandchild),
      claim(childOne, 50),
    ])
    const events = new MemoryEvents()
    events.unconfirmed = () => (events.stored.has(binding.id) ? [] : [childTwo])
    const walk = events.trustNetwork.bind(events)
    // The claim makes the account a person the root trusts.
    events.trustNetwork = (roots, limits, now) => {
      if (events.stored.has(binding.id)) {
        events.stored.set('link', claim(root, 1, childTwo))
      }
      return walk(roots, limits, now)
    }
    const { result } = await run(client, {}, { events })
    expect(result.authors).toEqual([root, childOne, childTwo, grandchild])
    const first = filters.find((filter) => filter.authors?.includes(childTwo))
    expect(first).toMatchObject({ kinds: [37911], authors: [childTwo], '#s': ['x.com'] })
    expect(result.complete).toBe(true)
  })

  it('asks a silent key once per run', async () => {
    const { client, filters } = relayWith([claim(root, 50, childOne)])
    const events = new MemoryEvents()
    events.unconfirmed = () => [childTwo]
    await run(client, {}, { events })
    expect(filters.filter((filter) => filter.authors?.includes(childTwo))).toHaveLength(1)
  })

  it('leaves a relay alone for the rest of the run when it does not answer', async () => {
    const dead = 'wss://dead.example'
    const { client } = relayWith([claim(root, 50, childOne), claim(childOne, 50, childTwo)])
    const asked: string[] = []
    const onProgress = vi.fn()
    const { result } = await run(
      {
        query: async (request) => {
          asked.push(request.relayUrl)
          if (request.relayUrl === dead) throw new Error('offline')
          await client.query(request)
        },
      },
      {},
      { relayUrls: [dead, relay], onProgress },
    )
    expect(asked.filter((url) => url === dead)).toHaveLength(1)
    expect(result.authors).toEqual([root, childOne, childTwo])
    expect(result.complete).toBe(false)
    expect(onProgress).toHaveBeenCalledTimes(2)
  })

  it('refreshes post subjects without since, cursors, or ineligible scopes', async () => {
    const postStatement = (id: string, kind: number, scope?: string): Event => ({
      id: id.repeat(64),
      pubkey: childOne,
      created_at: 10,
      kind,
      tags: [
        ['d', VALID_D],
        ['i', 'post:id:9'],
        ...(kind === 37914 ? [['score', '80']] : [['v', '1']]),
        ...(scope ? [['s', scope]] : []),
      ],
      content: '',
      sig: id.repeat(128),
    })
    const trust = postStatement('1', 37909, 'x.com')
    const rating = postStatement('2', 37914, 'x.com')
    const otherSite = postStatement('3', 37909, 'example.com')
    const unscopedRating = postStatement('4', 37914)
    const cursors = new MemoryCursors()
    const events = new MemoryEvents()
    const client: RelayQueryClient = {
      query: vi.fn(async (request) => {
        expect(request.filter).toEqual({
          kinds: [37914],
          '#i': ['post:id:9'],
          '#s': ['x.com'],
          limit: 200,
        })
        for (const value of [trust, rating, otherSite, unscopedRating]) {
          await request.onEvent(value)
        }
      }),
    }

    const result = await synchronizer({
      client,
      cursors,
      events,
      clock,
    }).refreshXPostSubjects({ relayUrls: [relay], postIds: ['9'] })

    expect(result.eventsStored).toBe(1)
    expect(result.complete).toBe(true)
    expect([...events.stored.keys()]).toEqual([rating.id])
    expect(cursors.setCursor).not.toHaveBeenCalled()

    const capped = await synchronizer({
      client,
      cursors,
      events: new MemoryEvents(),
      clock,
    }).refreshXPostSubjects({ relayUrls: [relay], postIds: ['9'], maxEvents: 1 })
    expect(capped.complete).toBe(false)
  })

  it('queries X account subject filters before author traversal', async () => {
    const client: RelayQueryClient = {
      query: vi.fn(async () => undefined),
    }

    await synchronizer({
      client,
      cursors: new MemoryCursors(),
      events: new MemoryEvents(),
      clock,
    }).synchronize({
      relayUrls: [relay],
      rootPubkeys: [root],
      scope: 'trust',
      overlapSeconds: 10,
      xUserIds: ['42', '99'],
      limits: oneAuthorLimits,
    })

    expect(client.query).toHaveBeenCalledWith(
      expect.objectContaining({
        relayUrl: relay,
        filter: expect.objectContaining(
          buildXAccountTrustDiscoveryFilter(['42', '99']),
        ),
      }),
    )
    expect(client.query).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: expect.objectContaining(
          buildAuthorTrustSyncFilter(root),
        ),
      }),
    )
    expect(client.query).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: expect.objectContaining(
          buildAuthorRatingSyncFilter(root),
        ),
      }),
    )
  })
})

describe('activePositivePubkeyEdges', () => {
  it('does not revive replaced, cancelled, or inactive edges', () => {
    const old = event({
      id: '9',
      createdAt: 10,
      target: childOne,
      d: 'slot',
    })
    const cancelled = event({
      id: 'a',
      createdAt: 11,
      target: childOne,
      value: '',
      d: 'slot',
    })
    const inactive = {
      ...event({
        id: 'b',
        createdAt: 12,
        target: childTwo,
        d: 'inactive',
      }),
      tags: [
        ['d', 'inactive'],
        ['p', childTwo],
        ['v', '1'],
        ['x', '201'],
      ],
    }

    expect(
      activePositivePubkeyEdges([old, cancelled, inactive], 200),
    ).toEqual([])
  })

  it('ignores edges with non-canonical d tags', () => {
    expect(
      activePositivePubkeyEdges(
        [
          {
            ...event({
              id: 'c',
              createdAt: 10,
              target: childOne,
            }),
            tags: [
              ['d', 'not-a-canonical-d-tag'],
              ['p', childOne],
              ['v', '1'],
            ],
          },
        ],
        200,
      ),
    ).toEqual([])
  })

  it('reads an author who uses other relays from the relays on their list', async () => {
    const far = 'wss://far.example'
    const dead = 'wss://dead.example'
    class ListedEvents extends MemoryEvents {
      async listWriteRelays() {
        return new Map([
          [root, [relay]],
          [childOne, [far]],
          [childTwo, [dead]],
        ])
      }
    }
    const events = new ListedEvents()
    const asked: Array<{ url: string; kind?: number; authors?: string[] }> = []
    const released: string[] = []
    const client: RelayQueryClient & { releaseRelay(url: string): void } = {
      releaseRelay: (url) => released.push(url),
      query: async (request) => {
        const { kinds, authors } = request.filter
        asked.push({ url: request.relayUrl, kind: kinds?.[0], authors })
        if (request.relayUrl === dead) throw new Error('offline')
        if (request.relayUrl === far && kinds?.[0] === 37909) {
          await request.onEvent(
            event({ id: '7', author: childOne, createdAt: 100, target: grandchild }),
          )
        }
      },
    }
    const result = await synchronizer({
      client,
      cursors: new MemoryCursors(),
      events,
      clock,
    }).syncAuthorSources({
      authors: [root, childOne, childTwo],
      relayUrls: [relay],
      scope: 'trust',
      overlapSeconds: 0,
    })

    expect(asked.filter(({ url }) => url === relay).map(({ kind }) => kind)).toEqual([10002])
    expect(asked.filter(({ url }) => url === far)).toEqual(
      [37909, 37910, 37911, 37914].map((kind) => ({ url: far, kind, authors: [childOne] })),
    )
    // One try, then the rest of an offline relay is skipped.
    expect(asked.filter(({ url }) => url === dead)).toHaveLength(1)
    expect(released.sort()).toEqual([dead, far])
    expect(result.eventsStored).toBe(1)
    expect(result.queries.every((query) => query.completed)).toBe(true)
  })
})
