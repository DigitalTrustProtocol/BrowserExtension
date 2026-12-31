/**
 * Small random networks, with a fixed seed. Every resolver in resolver-suite.ts
 * must give the answer of `expected`, a slow and plain reading of
 * docs/ResolverRules.md and docs/binding-resolution.md that shares no code with
 * the walk. The order in which events arrive, and what else is asked in the same
 * walk, must not matter.
 *
 * When this fails: lower NETWORKS to the first bad one and remove events until
 * the difference is gone.
 */
import { describe, expect, it } from 'vitest'
import { GraphManager } from '../background/graphManager'
import type { RuntimeContext } from '../background/runtimeContext'
import { emptyNEventColumns } from '../lib/nostr/nip37909'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-37911'
import { RATING_STATEMENT_KIND } from '../lib/nostr/kind-37914'
import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-37909'
import { awaitedKeys } from '../relay/trust-network'
import { networkDepth } from '../shared/wot-max-degree'
import { BINDING_FOLLOW_LEVELS, type BindingFollow } from '../shared/wot-binding-follow'
import type { EventRecord } from '../storage/types'
import { executeOthersQuery } from './others'
import { executeTrustQuery, executeTrustQueryBatch } from './query'
import { executeRatingQuery } from './ratings/ArtifactRatingResolver'
import { RESOLVERS, type ResolverUnderTest } from './resolver-suite'
import { StepResolver } from './trust'
import { Graph } from './trust/Graph'
import type { TrustQuery, TrustSubject } from './types'

const NETWORKS = 250
const NOW = 100
const PEOPLE = 6
const ACCOUNTS = 4
const POST = 'post:id:9'
const CONTEXTS = ['rate:information', 'rate', '']

const key = (n: number): string => String(n).padStart(64, 'a')
const account = (n: number): string => `user:id:${n + 1}`
const ME = key(0)

interface Network {
  events: EventRecord[]
  bios: Map<string, string>
}

interface Answer {
  degree: number
  events: string[]
}

type Random = (below: number) => number

function seeded(seed: number): Random {
  let state = seed
  return (below) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}

function shuffled<T>(items: readonly T[], random: Random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = random(i + 1)
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

function randomNetwork(random: Random): { all: EventRecord[]; network: Network } {
  const all: EventRecord[] = []
  const count = 8 + random(45)
  for (let n = 0; n < count; n += 1) {
    const pick = random(100)
    const kind =
      pick < 40 ? TRUST_STATEMENT_KIND
      : pick < 65 ? AVATAR_TRUST_KIND
      : pick < 88 ? BINDING_STATEMENT_KIND
      : RATING_STATEMENT_KIND
    const author = key(random(PEOPLE))
    const row: EventRecord = {
      ...emptyNEventColumns(),
      id: String(n).padStart(64, '0'),
      pubkey: author,
      created_at: 1 + random(6),
      kind,
      tags: [],
      content: '',
      sig: '',
      firstSeenAt: 0,
      addressKey: '',
      s: 'x.com',
    }
    if (kind === BINDING_STATEMENT_KIND) {
      row.i = account(random(ACCOUNTS))
      row.v = ['1', '1', '1', '1', '0', ''][random(6)]!
      if (row.v === '1') row.p = random(5) < 2 ? author : key(random(PEOPLE))
    } else if (kind === RATING_STATEMENT_KIND) {
      row.i = POST
      row.score = random(5) === 0 ? '' : String(random(6) * 20)
    } else {
      if (kind === TRUST_STATEMENT_KIND) row.p = key(random(PEOPLE))
      else row.i = account(random(ACCOUNTS))
      row.c = [...CONTEXTS, CONTEXTS[0]!, 'other'][random(5)]!
      row.v = ['1', '1', '1', '1', '0', '-1', ''][random(7)]!
      row.delegated = row.v === '1' && random(4) > 0
      const window = random(14)
      if (window === 0) row.y = NOW - 50
      if (window === 1) row.x = NOW + 50
    }
    const slot = kind === BINDING_STATEMENT_KIND ? row.i : `${row.p || row.i}:${row.c}`
    row.addressKey = `${kind}:${author}:${slot}`
    all.push(row)
  }
  const newest = new Map<string, EventRecord>()
  for (const row of all) {
    const known = newest.get(row.addressKey)
    if (
      !known ||
      row.created_at > known.created_at ||
      (row.created_at === known.created_at && row.id < known.id)
    ) {
      newest.set(row.addressKey, row)
    }
  }
  const bios = new Map<string, string>()
  for (let n = 0; n < ACCOUNTS; n += 1) {
    if (random(5) < 2) bios.set(account(n), key(random(PEOPLE)))
  }
  return { all, network: { events: [...newest.values()], bios } }
}

function build(events: readonly EventRecord[], bios: Network['bios']): Graph {
  const graph = new Graph()
  for (const [avatar, pubkey] of bios) graph.setIdentityLink(avatar, pubkey)
  for (const event of events) {
    const row = structuredClone(event)
    if (row.kind === BINDING_STATEMENT_KIND) graph.applyBinding(row)
    else graph.applyTrustEvent(row)
  }
  return graph
}

/** One author, one person: ResolverRules § One person. */
function current(about?: EventRecord, aboutKey?: EventRecord): EventRecord | undefined {
  if (!about || !aboutKey) return about ?? aboutKey
  if (about.c.length !== aboutKey.c.length) {
    return about.c.length > aboutKey.c.length ? about : aboutKey
  }
  return about.created_at > aboutKey.created_at ? about : aboutKey
}

function enough(votes: readonly EventRecord[], threshold: number): boolean {
  const trust = votes.filter((vote) => vote.v === '1').length
  const scored = trust + votes.filter((vote) => vote.v === '-1').length
  return scored > 0 && Math.round((100 * trust) / scored) >= threshold
}

const delegates = (votes: readonly EventRecord[]): boolean => votes.some((vote) => vote.delegated)

/** The rules, one degree at a time, with sideways 1. */
function expected(
  { events, bios }: Network,
  subject: TrustSubject,
  options: { follow: BindingFollow; maxDepth: number; threshold: number },
): Answer {
  const { follow, maxDepth, threshold } = options
  const rating = subject.value === POST
  const active = events.filter((row) => row.v !== '' || row.score !== '')
  const inTime = (row: EventRecord) => NOW >= (row.x ?? 0) && NOW <= (row.y ?? NOW)
  const says = (author: string, kind: number, about: string): EventRecord | undefined => {
    for (const context of kind === RATING_STATEMENT_KIND ? [''] : CONTEXTS) {
      const found = active.find(
        (row) =>
          row.kind === kind && row.pubkey === author && row.c === context &&
          (row.p || row.i) === about && inTime(row),
      )
      if (found) return found
    }
    return undefined
  }
  const claims = active.filter((row) => row.kind === BINDING_STATEMENT_KIND)
  const claimOf = (author: string, avatar: string) =>
    claims.find((row) => row.pubkey === author && row.i === avatar)

  // Claims of the people heard so far: avatar → key → its nearest degree and authors.
  const recorded = new Map<string, Map<string, { degree: number; authors: string[] }>>()
  const read = new Set<string>()
  const record = (author: string, degree: number): string[] => {
    if (read.has(author)) return []
    read.add(author)
    const named: string[] = []
    for (const { pubkey, i, p } of claims) {
      if (pubkey !== author || !p) continue
      const rows = recorded.get(i) ?? new Map()
      recorded.set(i, rows)
      const row = rows.get(p) ?? { degree, authors: [] }
      rows.set(p, row)
      if (row.degree !== degree) continue
      row.authors.push(author)
      named.push(i)
    }
    return named
  }
  const confirmed = (avatar: string): EventRecord | undefined => {
    const bio = bios.get(avatar)
    const claim = bio === undefined ? undefined : claimOf(bio, avatar)
    return claim?.p === bio ? claim : undefined
  }
  const keyOf = (avatar: string, level: BindingFollow): string | undefined => {
    const proof = confirmed(avatar)
    const own = claimOf(ME, avatar)
    const ownDecides = own !== undefined && (!proof || own.created_at > proof.created_at)
    if (ownDecides && own.v === '0') return undefined
    if (proof && !ownDecides) return proof.p
    if (level === 'confirmed') return undefined
    const rows = [...(recorded.get(avatar) ?? [])]
    if (rows.length === 0) return level === 'bio' ? bios.get(avatar) : undefined
    const nearest = Math.min(...rows.map(([, row]) => row.degree))
    if (level === 'own' && nearest > 0) return undefined
    const [first, second] = rows
      .filter(([, row]) => row.degree === nearest)
      .sort((a, b) => b[1].authors.length - a[1].authors.length)
    return first![1].authors.length === second?.[1].authors.length ? undefined : first![0]
  }

  const met = new Map<string, { degree: number; votes: EventRecord[] }>([[ME, { degree: 0, votes: [] }]])
  const expanded = new Set<string>()
  const waiting = new Set<string>()
  const spoke = new Map<string, number>()
  let tooDeep: string[] = []
  let layer = [ME]
  let quiet: Answer = { degree: 0, events: [] }
  const ids = (rows: readonly EventRecord[]) => rows.map((row) => row.id).sort()

  for (let degree = 1; degree <= maxDepth && layer.length > 0; degree += 1) {
    const here = degree - 1
    const avatars = layer.filter((id) => id.startsWith('user:id:'))
    const signers = layer.filter((id) => !id.startsWith('user:id:'))
    const trusted = signers.filter((id) => id === ME || enough(met.get(id)!.votes, threshold))
    const speakers = new Set(trusted.filter((id) => id === ME || delegates(met.get(id)!.votes)))
    const raters = new Set(trusted)
    for (const id of speakers) record(id, here)

    /** The key this avatar leads to now, if the walk may go through it. */
    const bind = (avatar: string, level: BindingFollow): string | undefined => {
      const pubkey = keyOf(avatar, level)
      if (!pubkey) {
        waiting.add(avatar)
        return undefined
      }
      waiting.delete(avatar)
      const person = met.get(avatar)!
      const signer = met.get(pubkey) ?? { degree: here, votes: [] }
      met.set(pubkey, signer)
      if (signer.degree < person.degree || expanded.has(pubkey)) return undefined
      const votes = new Map(person.votes.map((vote) => [vote.pubkey, vote]))
      if (signer.degree === person.degree) {
        for (const vote of signer.votes) {
          votes.set(vote.pubkey, vote.v === '-1' ? vote : current(votes.get(vote.pubkey), vote)!)
        }
      }
      if (!enough([...votes.values()], threshold)) return undefined
      raters.add(pubkey)
      return delegates([...votes.values()]) ? pubkey : undefined
    }
    const bindAll = (list: Iterable<string>, level: BindingFollow): void => {
      let keys = [...list].flatMap((avatar) => bind(avatar, level) ?? [])
      for (let depth = 1; keys.length > 0; depth += 1) {
        for (const pubkey of keys) speakers.add(pubkey)
        const named = keys.flatMap((pubkey) => record(pubkey, here))
        const woken = [...new Set(named)].filter((avatar) => waiting.has(avatar))
        if (depth > 1) {
          tooDeep.push(...woken)
          return
        }
        keys = woken.flatMap((avatar) => bind(avatar, claimsOnly) ?? [])
      }
    }
    const claimsOnly = follow === 'bio' ? 'network' : follow
    const late = tooDeep
    tooDeep = []
    bindAll(new Set([...avatars, ...late, ...waiting]), claimsOnly)
    if (follow === 'bio') bindAll(avatars.filter((avatar) => waiting.has(avatar)), 'bio')

    if (subject.type === 'i' && !rating) {
      // The account and its key are one person, read from everyone who has spoken.
      for (const id of speakers) if (!spoke.has(id)) spoke.set(id, degree)
      const pubkey = keyOf(subject.value, follow)
      const said = [...spoke].flatMap(([author, at]) => {
        const row = current(
          says(author, AVATAR_TRUST_KIND, subject.value),
          pubkey && pubkey !== author ? says(author, TRUST_STATEMENT_KIND, pubkey) : undefined,
        )
        return row ? [{ at, row }] : []
      })
      const scored = said.filter(({ row }) => row.v !== '0')
      const nearest = Math.min(...(scored.length > 0 ? scored : said).map(({ at }) => at))
      quiet = {
        degree: scored.length > 0 ? nearest : 0,
        events: ids(said.filter(({ at }) => at === nearest).map(({ row }) => row)),
      }
      const settled =
        follow === 'confirmed' || follow === 'own' || recorded.has(subject.value) ||
        confirmed(subject.value) !== undefined || claimOf(ME, subject.value) !== undefined
      const named = claims.filter((row) => row.i === subject.value && row.p).map((row) => row.p)
      if (follow === 'bio') named.push(bios.get(subject.value) ?? '')
      const mayChange =
        !settled &&
        named.some((other) =>
          [...spoke].some(
            ([author, at]) =>
              at <= nearest && author !== other && says(author, TRUST_STATEMENT_KIND, other),
          ),
        )
      if (scored.length > 0 && !mayChange) return quiet
    } else {
      const kind = rating ? RATING_STATEMENT_KIND : TRUST_STATEMENT_KIND
      const said = [...(rating ? new Set([...speakers, ...raters]) : speakers)]
        .filter((author) => author !== subject.value)
        .flatMap((author) => says(author, kind, subject.value) ?? [])
      if (said.some((row) => rating || row.v !== '0')) return { degree, events: ids(said) }
      if (quiet.events.length === 0) quiet = { degree: 0, events: ids(said) }
    }

    const next = new Set<string>()
    for (const author of speakers) expanded.add(author)
    for (const author of speakers) {
      for (const kind of [TRUST_STATEMENT_KIND, AVATAR_TRUST_KIND]) {
        const about = active.filter((row) => row.kind === kind && row.pubkey === author)
        for (const id of new Set(about.map((row) => row.p || row.i))) {
          const vote = says(author, kind, id)
          if (!vote) continue
          const node = met.get(id) ?? { degree, votes: [] }
          met.set(id, node)
          if (node.degree !== degree) continue
          node.votes.push(vote)
          next.add(id)
        }
      }
    }
    layer = [...next]
  }
  return quiet
}

const SUBJECTS: TrustSubject[] = [
  ...Array.from({ length: PEOPLE }, (_, n) => ({ type: 'p' as const, value: key(n) })),
  ...Array.from({ length: ACCOUNTS }, (_, n) => ({ type: 'i' as const, value: account(n) })),
]

function ask(resolver: ResolverUnderTest, graph: Graph, queries: TrustQuery[]) {
  const view = (result: { degree: number; sourceEventIds: string[] }): Answer => ({
    degree: result.degree,
    events: [...result.sourceEventIds].sort(),
  })
  const { subject: _, ...options } = queries[0]!
  const post = { ...options, context: '', subject: { type: 'i' as const, value: POST } }
  return {
    alone: queries.map((query) => view(executeTrustQuery(graph, resolver, query, 1))),
    together: executeTrustQueryBatch(graph, resolver, queries, 1).map(view),
    rating: view(executeRatingQuery(graph, resolver, post, 1, { maxDepth: 4 })),
  }
}

describe.each(RESOLVERS)('random networks: $name', ({ create }) => {
  it('gives the answer of the rules, alone, in a batch, and in any order', () => {
    const resolver = create()
    for (let seed = 1; seed <= NETWORKS; seed += 1) {
      const random = seeded(seed)
      const { all, network } = randomNetwork(random)
      const loaded = build(network.events, network.bios)
      // Late, replaced, and repeated events, as sync brings them.
      const synced = build(shuffled([...all, ...all.slice(0, 5)], random), network.bios)
      const follow = BINDING_FOLLOW_LEVELS[seed % 4]!
      const threshold = [75, 50, 100][seed % 3]!
      const maxDepth = 2 + (seed % 5)
      const queries = SUBJECTS.map((subject) => ({
        rootPubkey: ME,
        subject,
        now: NOW,
        bindingFollow: follow,
        bounds: { maxDepth },
        followTrustThreshold: threshold,
      }))
      const answer = (subject: TrustSubject) =>
        expected(network, subject, { follow, maxDepth, threshold })
      const trust = SUBJECTS.map(answer)
      const wanted = { alone: trust, together: trust, rating: answer({ type: 'i', value: POST }) }
      expect(ask(resolver, loaded, queries), `network ${seed}`).toEqual(wanted)
      expect(ask(resolver, synced, queries), `network ${seed}, synced`).toEqual(wanted)
    }
  })
})

describe('random networks: what others said', () => {
  const people = (graph: Graph, resolver: StepResolver, query: TrustQuery) =>
    executeOthersQuery(graph, resolver, query, { limit: 99, notesOnly: false })

  it('has the people of the score, also after the own answer', () => {
    const resolver = new StepResolver()
    let compared = 0
    for (let seed = 1; seed <= NETWORKS; seed += 1) {
      const { network } = randomNetwork(seeded(seed))
      const follow = BINDING_FOLLOW_LEVELS[seed % 4]!
      const threshold = [75, 50, 100][seed % 3]!
      const maxDepth = 2 + (seed % 5)
      const options = { follow, maxDepth, threshold }
      const ask = { rootPubkey: ME, now: NOW, bindingFollow: follow, bounds: { maxDepth }, followTrustThreshold: threshold }

      // A rating never changes the network, so the own one can be taken out.
      const post: TrustSubject = { type: 'i', value: POST }
      const isMine = (row: EventRecord) => row.pubkey === ME && row.kind === RATING_STATEMENT_KIND
      const without = { ...network, events: network.events.filter((row) => !isMine(row)) }
      const mine = { ...network.events[0]!, ...emptyNEventColumns(), id: 'f'.repeat(64), pubkey: ME, created_at: 9, kind: RATING_STATEMENT_KIND, i: POST, s: 'x.com', score: '100', addressKey: 'mine' }
      const wanted = expected(without, post, options)
      const found = people(build(without.events, network.bios), resolver, { ...ask, subject: post, context: '' })
      const nearest = found.others.filter((other) => other.distance === wanted.degree - 1)
      expect(nearest.map((other) => other.eventId).sort(), `network ${seed}`).toEqual(wanted.events)
      expect(found.others[0]?.distance ?? -1, `network ${seed}`).toBe(wanted.degree - 1)
      const rated = build([...without.events, mine], network.bios)
      expect(people(rated, resolver, { ...ask, subject: post, context: '' }), `network ${seed}`).toEqual(found)

      const graph = build(network.events, network.bios)
      for (const subject of SUBJECTS) {
        const answer = expected(network, subject, options)
        const { others } = people(graph, resolver, { ...ask, subject })
        const own = resolver.followedSigner(subject.value)
        const rows = network.events.filter((row) => answer.events.includes(row.id) && row.pubkey !== ME && row.pubkey !== own)
        const ids = others.map((other) => other.eventId)
        if (answer.degree > 0) expect(ids, `network ${seed}, ${subject.value}`).toEqual(expect.arrayContaining(rows.map((row) => row.id)))
        expect(others.some((other) => other.author === ME || other.author === subject.value), `network ${seed}`).toBe(false)
        compared += rows.length
      }
    }
    expect(compared).toBeGreaterThan(200)
  })
})

/**
 * What relay sync would bring: the own statements first, then those of the people found,
 * and from the keys that are awaited only which account is theirs, until nobody new is found.
 * For an account whose bio names a key it also asks what anybody says about the account.
 */
function fetched({ events, bios }: Network, follow: BindingFollow, maxDepth: number): Graph {
  const known = new Set<EventRecord>(
    events.filter((event) => event.pubkey === ME || (event.i !== '' && bios.has(event.i))),
  )
  for (;;) {
    const graph = build([...known], bios)
    const manager = new GraphManager({ graph, bindingFollow: () => follow } as RuntimeContext)
    const limits = { maxDepth, maxTotalAuthors: 1_000, maxEvents: 100_000 }
    const network = manager.trustNetwork([ME], limits, NOW)
    const before = known.size
    for (const event of events) {
      if (
        network.authors.includes(event.pubkey) ||
        (event.kind === BINDING_STATEMENT_KIND && awaitedKeys(network).includes(event.pubkey))
      ) {
        known.add(event)
      }
    }
    if (known.size === before) return graph
  }
}

describe('random networks: what is fetched', () => {
  it('is enough: one step more brings no other answer', () => {
    const resolver = new StepResolver()
    let [left, scored] = [0, 0]
    for (let seed = 1; seed <= NETWORKS * 8; seed += 1) {
      const { network } = randomNetwork(seeded(seed))
      const follow = BINDING_FOLLOW_LEVELS[seed % 4]!
      const maxDepth = 1 + (seed % 5)
      const options = { rootPubkey: ME, now: NOW, bindingFollow: follow, bounds: { maxDepth }, followTrustThreshold: [75, 50, 100][seed % 3]! }
      const more = fetched(network, follow, maxDepth)
      const part = fetched(network, follow, networkDepth(maxDepth))
      const answers = (graph: Graph) => ({
        trust: SUBJECTS.map((subject) => {
          const result = executeTrustQuery(graph, resolver, { ...options, subject }, 1)
          return { subject: subject.value, degree: result.degree, events: [...result.sourceEventIds].sort(), circle: [result.circle?.trust ?? 0, result.circle?.distrust ?? 0, result.circle?.changed ?? 0] }
        }),
        rating: [...executeRatingQuery(graph, resolver, { ...options, context: '', subject: { type: 'i', value: POST } }, 1, { maxDepth }).sourceEventIds].sort(),
      })
      const wanted = answers(more)
      expect(answers(part), `network ${seed}, Max degree ${maxDepth}, ${follow}`).toEqual(wanted)
      left += more.edgesList.length - part.edgesList.length
      scored += wanted.trust.filter((answer) => answer.degree === maxDepth).length
    }
    expect(left).toBeGreaterThan(300)
    expect(scored).toBeGreaterThan(100)
  })
})
