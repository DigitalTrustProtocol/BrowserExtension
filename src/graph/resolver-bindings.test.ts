/**
 * Avatar binding in the walk, for every resolver in resolver-suite.ts.
 * Expectations come from docs/binding-resolution.md, not from any one
 * resolver. Every case is checked with the events inserted in two orders:
 * node indexes and map order change, and the answer must not.
 */
import { describe, expect, it } from 'vitest'
import { emptyNEventColumns } from '../lib/nostr/nip32009'
import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-32009'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-32010'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import type { EventRecord } from '../storage/types'
import { RESOLVERS, type ResolverUnderTest } from './resolver-suite'
import { Graph } from './trust/Graph'
import type { IBindingEvent } from './trust/types'
import type { IResolveStrategyOptions } from './trust/IResolveStrategy'
import type { AvatarScore } from './trust/Score'
import type { TrustValue } from './types'

/**
 * Spec cases a resolver is known to miss, by resolver name and case title.
 * Empty today. A resolver under construction lists its misses here; each runs
 * as `it.fails`, so a fix turns it red until its title is removed.
 */
const KNOWN_GAPS: Readonly<Record<string, readonly string[]>> = {}

const NOW = 10
const ROOT = 'root'
const AVATAR = 'user:id:avatar'
const I1 = 'user:id:i1'
const I2 = 'user:id:i2'

interface Fixture {
  edges: EventRecord[]
  binds?: IBindingEvent[]
  /** Avatar nodes that no edge names. */
  nodes?: string[]
  /** Avatar → identity-link pubkey. */
  identityLinks?: Record<string, string>
}

function signerEdge(id: string, from: string, to: string, value: TrustValue): EventRecord {
  return {
    ...emptyNEventColumns(),
    id,
    pubkey: from,
    created_at: 1,
    kind: TRUST_STATEMENT_KIND,
    tags: [],
    content: '',
    sig: '',
    firstSeenAt: 0,
    addressKey: `${TRUST_STATEMENT_KIND}:${from}:${id}`,
    p: to,
    v: String(value),
    delegated: value === 1,
  }
}

function avatarEdge(id: string, from: string, avatar: string, value: TrustValue): EventRecord {
  return {
    ...emptyNEventColumns(),
    id,
    pubkey: from,
    created_at: 1,
    kind: AVATAR_TRUST_KIND,
    tags: [],
    content: '',
    sig: '',
    firstSeenAt: 0,
    addressKey: `${AVATAR_TRUST_KIND}:${from}:${id}`,
    i: avatar,
    s: 'x.com',
    v: String(value),
    delegated: value === 1,
  }
}

function binding(author: string, avatar: string, pubkey: string): IBindingEvent {
  return {
    id: `bind-${author}-${avatar}-${pubkey}`,
    pubkey: author,
    created_at: 1,
    kind: BINDING_STATEMENT_KIND,
    addressKey: `${BINDING_STATEMENT_KIND}:${author}:${avatar}`,
    i: avatar,
    s: 'x.com',
    p: pubkey,
  }
}

/** root trusts each author. */
function rootTrusts(authors: readonly string[]): EventRecord[] {
  return authors.map((author) => signerEdge(`root-${author}`, ROOT, author, 1))
}

/** Each author binds `avatar` to `pubkey`. */
function bindsFrom(authors: readonly string[], avatar: string, pubkey: string): IBindingEvent[] {
  return authors.map((author) => binding(author, avatar, pubkey))
}

type Order = 'forward' | 'reverse'

function build(fixture: Fixture, order: Order): Graph {
  const graph = new Graph()
  const edges = order === 'forward' ? fixture.edges : [...fixture.edges].reverse()
  const binds = order === 'forward' ? (fixture.binds ?? []) : [...(fixture.binds ?? [])].reverse()
  if (order === 'reverse') for (const row of binds) graph.applyBinding(row)
  for (const edge of edges) graph.applyTrustEvent(edge)
  if (order === 'forward') for (const row of binds) graph.applyBinding(row)
  for (const id of fixture.nodes ?? []) graph.addNode(id, 'i')
  for (const [avatar, pubkey] of Object.entries(fixture.identityLinks ?? {})) {
    graph.setIdentityLink(avatar, pubkey)
  }
  return graph
}

/** Run `check` on the graph built in each insertion order. */
function inBothOrders(fixture: Fixture, check: (graph: Graph) => void): void {
  for (const order of ['forward', 'reverse'] as const) {
    try {
      check(build(fixture, order))
    } catch (error) {
      if (error instanceof Error) error.message = `[${order} insertion] ${error.message}`
      throw error
    }
  }
}

function options(graph: Graph, sideways: number, extra: Partial<IResolveStrategyOptions> = {}): IResolveStrategyOptions {
  return {
    graph,
    format: 'default',
    followTrustThreshold: 1,
    now: NOW,
    maxDepth: 6,
    trustContext: '',
    scoreContext: '',
    bindings: { expand: { sideways } },
    ...extra,
  }
}

interface AvatarView {
  score: AvatarScore | undefined
  /** The npub this avatar resolved to. */
  signer: string | undefined
  verified: boolean
  /** Voting rows: npub → votes at the nearest degree. */
  tally: Record<string, number>
  /** Every stored row: npub → the degree that opened it. */
  stored: Record<string, number>
}

/** Avatar subjects, walked on to `maxDepth`, then each one's npub and rows. */
function resolveAvatars(
  resolver: ResolverUnderTest,
  graph: Graph,
  avatars: readonly string[],
  maxDepth: number,
): Record<string, AvatarView> {
  const scores = resolver.resolveMulti(ROOT, [...avatars], options(graph, 0, {
    kind: AVATAR_TRUST_KIND,
    stopWhenFound: false,
    maxDepth,
  }))
  const id = (index: number): string => graph.nodesList[index]?.id ?? `#${index}`
  const views: Record<string, AvatarView> = {}
  for (const avatar of avatars) {
    const score = scores.find((row) => row.subject === avatar) as AvatarScore | undefined
    const tally: Record<string, number> = {}
    for (const link of resolver.claimsFor(avatar)) tally[id(link.pIndex)] = link.votedCount
    const stored: Record<string, number> = {}
    for (const link of resolver.recordedClaims(avatar)) stored[id(link.pIndex)] = link.degree
    views[avatar] = {
      score,
      signer: score?.signerLink ? id(score.signerLink.pIndex) : undefined,
      verified: score?.signerLink?.verified ?? false,
      tally,
      stored,
    }
  }
  return views
}

describe.each(RESOLVERS)('$name bindings', (entry) => {
  const gaps = new Set(KNOWN_GAPS[entry.name] ?? [])
  const titles = new Set<string>()

  /** One case. Titles are the keys of KNOWN_GAPS, so they are unique. */
  function spec(title: string, fn: () => void): void {
    if (titles.has(title)) throw new Error(`Duplicate case title: ${title}`)
    titles.add(title)
    ;(gaps.has(title) ? it.fails : it)(title, fn)
  }

  function expectReach(fixture: Fixture, subject: string, sideways: number, connected: boolean, degree = 0): void {
    inBothOrders(fixture, (graph) => {
      const scores = entry.create().resolve(ROOT, subject, options(graph, sideways))
      const score = scores.find((row) => row.subject === subject)
      expect(score?.connected ?? false).toBe(connected)
      expect(score?.count ?? 0).toBe(connected ? 1 : 0)
      if (connected) expect(score?.degree).toBe(degree)
    })
  }

  function avatars(
    fixture: Fixture,
    subjects: readonly string[],
    maxDepth: number,
    check: (views: Record<string, AvatarView>) => void,
  ): void {
    inBothOrders(fixture, (graph) => check(resolveAvatars(entry.create(), graph, subjects, maxDepth)))
  }

  describe('signers only', () => {
    const chain: Fixture = {
      edges: [
        signerEdge('root-alice', ROOT, 'alice', 1),
        signerEdge('alice-bob', 'alice', 'bob', 1),
        signerEdge('root-neve', ROOT, 'neve', -1),
        signerEdge('neve-carol', 'neve', 'carol', 1),
        signerEdge('root-nil', ROOT, 'nil', 0),
        signerEdge('nil-dave', 'nil', 'dave', 1),
      ],
    }

    spec('reaches a direct signer and a two-hop signer', () => {
      expectReach(chain, 'alice', 0, true, 1)
      expectReach(chain, 'bob', 0, true, 2)
    })

    spec('does not hop a distrusted or neutral signer', () => {
      expectReach(chain, 'neve', 0, true, 1)
      expectReach(chain, 'carol', 0, false)
      expectReach(chain, 'dave', 0, false)
    })

    spec('keeps the same signer result when sideways expand is on', () => {
      expectReach(chain, 'bob', 1, true, 2)
      expectReach(chain, 'carol', 1, false)
    })
  })

  describe('avatars with no binding', () => {
    // root -32010-> avatar, and bob (never introduced) trusts target.
    const lone: Fixture = {
      edges: [avatarEdge('root-avatar', ROOT, AVATAR, 1), signerEdge('bob-target', 'bob', 'target', 1)],
    }
    // root -32009-> alice -32010-> avatar. Still no 32011.
    const viaSigner: Fixture = {
      edges: [
        signerEdge('root-alice', ROOT, 'alice', 1),
        avatarEdge('alice-avatar', 'alice', AVATAR, 1),
        signerEdge('bob-target', 'bob', 'target', 1),
      ],
    }
    const distrusted: Fixture = {
      edges: [avatarEdge('root-avatar', ROOT, AVATAR, -1), signerEdge('bob-target', 'bob', 'target', 1)],
      binds: [binding(ROOT, AVATAR, 'bob')],
    }

    for (const sideways of [0, 1]) {
      spec(`sideways ${sideways} does not walk past an unbound avatar`, () => {
        expectReach(lone, 'target', sideways, false)
        expectReach(viaSigner, 'target', sideways, false)
      })

      spec(`sideways ${sideways} does not hop a distrusted avatar`, () => {
        expectReach(distrusted, 'target', sideways, false)
      })
    }
  })

  describe('a bound avatar pulls its signer down', () => {
    // alice publishes the bind. The avatar binds to bob in the degree it is
    // opened, so bob's target is degree 3. The link is not an extra hop.
    const fromVisitedAuthor: Fixture = {
      edges: [
        signerEdge('root-alice', ROOT, 'alice', 1),
        avatarEdge('alice-avatar', 'alice', AVATAR, 1),
        signerEdge('bob-target', 'bob', 'target', 1),
      ],
      binds: [binding('alice', AVATAR, 'bob')],
    }
    // alice and the avatar arrive together. The bind applies in that degree.
    const fromSibling: Fixture = {
      edges: [
        signerEdge('root-alice', ROOT, 'alice', 1),
        avatarEdge('root-avatar', ROOT, AVATAR, 1),
        signerEdge('bob-target', 'bob', 'target', 1),
      ],
      binds: [binding('alice', AVATAR, 'bob')],
    }
    // carol is one signer hop past alice and publishes the bind.
    const fromLaterAuthor: Fixture = {
      edges: [
        signerEdge('root-alice', ROOT, 'alice', 1),
        signerEdge('alice-carol', 'alice', 'carol', 1),
        avatarEdge('alice-avatar', 'alice', AVATAR, 1),
        signerEdge('bob-target', 'bob', 'target', 1),
      ],
      binds: [binding('carol', AVATAR, 'bob')],
    }

    for (const sideways of [0, 1]) {
      spec(`sideways ${sideways} expands bob when the visited author already bound the avatar`, () => {
        expectReach(fromVisitedAuthor, 'target', sideways, true, 3)
      })

      spec(`sideways ${sideways} binds a sibling signer before the next hop`, () => {
        expectReach(fromSibling, 'target', sideways, true, 2)
      })

      spec(`sideways ${sideways} waits for the later author, then pulls bob`, () => {
        expectReach(fromLaterAuthor, 'target', sideways, true, 3)
      })
    }

    spec('a self-bind by bob pulls bob once bob is visited, with or without sideways', () => {
      const fixture: Fixture = {
        edges: [
          signerEdge('root-bob', ROOT, 'bob', 1),
          signerEdge('bob-target', 'bob', 'target', 1),
          avatarEdge('bob-avatar', 'bob', AVATAR, 1),
        ],
        binds: [binding('bob', AVATAR, 'bob')],
      }
      expectReach(fixture, 'target', 0, true, 2)
      expectReach(fixture, 'target', 1, true, 2)
    })
  })

  describe('an avatar stops when its signer is already in the walk', () => {
    // bob is reached from root. The avatar also names bob. target is bob's
    // hop, so it is found on bob's own expansion. late is not bob's hop.
    const alreadyIn: Fixture = {
      edges: [
        signerEdge('root-bob', ROOT, 'bob', 1),
        signerEdge('root-alice', ROOT, 'alice', 1),
        signerEdge('bob-target', 'bob', 'target', 1),
        signerEdge('late-secret', 'late', 'secret', 1),
        avatarEdge('alice-avatar', 'alice', AVATAR, 1),
      ],
      binds: [binding('alice', AVATAR, 'bob')],
    }

    spec('sideways off still uses the signer already expanded', () => {
      expectReach(alreadyIn, 'target', 0, true, 2)
      expectReach(alreadyIn, 'secret', 0, false)
    })

    spec('sideways on does not open a second walk from the avatar', () => {
      expectReach(alreadyIn, 'target', 1, true, 2)
      expectReach(alreadyIn, 'secret', 1, false)
    })

    spec('no binding stops at the avatar the same way', () => {
      const fixture: Fixture = {
        edges: [
          signerEdge('root-bob', ROOT, 'bob', 1),
          signerEdge('bob-target', 'bob', 'target', 1),
          signerEdge('late-secret', 'late', 'secret', 1),
          avatarEdge('root-avatar', ROOT, AVATAR, 1),
        ],
      }
      for (const sideways of [0, 1]) {
        expectReach(fixture, 'target', sideways, true, 2)
        expectReach(fixture, 'secret', sideways, false)
      }
    })
  })

  describe('mixed avatar and signer hops', () => {
    const boundAndFree: Fixture = {
      edges: [
        signerEdge('root-alice', ROOT, 'alice', 1),
        avatarEdge('alice-bound', 'alice', 'user:id:bound', 1),
        avatarEdge('alice-free', 'alice', 'user:id:free', 1),
        signerEdge('bob-bound-target', 'bob', 'bound-target', 1),
        signerEdge('free-target-edge', 'free-signer', 'free-target', 1),
      ],
      binds: [binding('alice', 'user:id:bound', 'bob')],
    }
    const nearerSigner: Fixture = {
      edges: [
        signerEdge('root-bob', ROOT, 'bob', 1),
        signerEdge('bob-target', 'bob', 'target', 1),
        signerEdge('root-alice', ROOT, 'alice', 1),
        signerEdge('alice-carol', 'alice', 'carol', 1),
        avatarEdge('carol-avatar', 'carol', AVATAR, 1),
      ],
      binds: [binding('carol', AVATAR, 'bob')],
    }

    for (const sideways of [0, 1]) {
      spec(`sideways ${sideways} follows the bound avatar and ignores the unbound one`, () => {
        expectReach(boundAndFree, 'bound-target', sideways, true, 3)
        expectReach(boundAndFree, 'free-target', sideways, false)
      })

      spec(`sideways ${sideways} keeps the shorter signer degree when an avatar names the same signer`, () => {
        expectReach(nearerSigner, 'target', sideways, true, 2)
      })
    }
  })

  describe('a contested avatar', () => {
    // a1 and a2 name different npubs, both real signers. 1:1 is a tie, so the
    // avatar resolves to nobody and is not a hop.
    const tie: Fixture = {
      edges: [
        ...rootTrusts(['a1', 'a2']),
        avatarEdge('root-avatar', ROOT, AVATAR, 1),
        signerEdge('x-w', 'x', 'w', 1),
        signerEdge('y-w', 'y', 'w', 1),
        signerEdge('z-target', 'z', 'target', 1),
      ],
      binds: [binding('a1', AVATAR, 'x'), binding('a2', AVATAR, 'y')],
    }
    const won: Fixture = {
      edges: [
        ...rootTrusts(['a1', 'a2', 'a3']),
        avatarEdge('root-avatar', ROOT, AVATAR, 1),
        signerEdge('x-w', 'x', 'w', 1),
        signerEdge('y-v', 'y', 'v', 1),
      ],
      binds: [...bindsFrom(['a1', 'a2'], AVATAR, 'x'), binding('a3', AVATAR, 'y')],
    }

    for (const sideways of [0, 1]) {
      spec(`sideways ${sideways} does not hop a tied avatar`, () => {
        expectReach(tie, 'target', sideways, false)
        expectReach(tie, 'w', sideways, false)
      })

      spec(`sideways ${sideways} hops through the strict winner`, () => {
        expectReach(won, 'w', sideways, true, 2)
        expectReach(won, 'v', sideways, false)
      })
    }
  })

  describe('sideways inside one degree', () => {
    // root trusts two avatars. alice (degree 1) binds a1 → bob. bob's own
    // claim binds a2 → carol. carol trusts target. a2 can bind only after
    // bob is bound, which is one sideways step.
    const chain: Fixture = {
      edges: [
        signerEdge('root-alice', ROOT, 'alice', 1),
        avatarEdge('root-a1', ROOT, 'user:id:a1', 1),
        avatarEdge('root-a2', ROOT, 'user:id:a2', 1),
        signerEdge('carol-target', 'carol', 'target', 1),
      ],
      binds: [binding('alice', 'user:id:a1', 'bob'), binding('bob', 'user:id:a2', 'carol')],
    }

    spec('sideways 0 records bob but does not bind a2 in this degree', () => {
      expectReach(chain, 'target', 0, false)
    })

    spec('sideways 1 binds a2 through bob, and carol matches in the same degree', () => {
      expectReach(chain, 'target', 1, true, 2)
    })

    spec('a two-link chain needs sideways 2', () => {
      const longer: Fixture = {
        edges: [
          signerEdge('root-alice', ROOT, 'alice', 1),
          avatarEdge('root-a1', ROOT, 'user:id:a1', 1),
          avatarEdge('root-a2', ROOT, 'user:id:a2', 1),
          avatarEdge('root-a3', ROOT, 'user:id:a3', 1),
          signerEdge('dave-target', 'dave', 'target', 1),
        ],
        binds: [
          binding('alice', 'user:id:a1', 'bob'),
          binding('bob', 'user:id:a2', 'carol'),
          binding('carol', 'user:id:a3', 'dave'),
        ],
      }
      expectReach(longer, 'target', 1, false)
      expectReach(longer, 'target', 2, true, 2)
    })
  })

  describe('an avatar left unbound waits for a later claim', () => {
    // The avatar arrives with alice at degree 1. carol, one hop past alice,
    // holds the only claim. With sideways on, carol's claim at degree 2 binds
    // the waiting avatar to bob, and bob's target is matched at degree 3.
    const waiting: Fixture = {
      edges: [
        avatarEdge('root-avatar', ROOT, AVATAR, 1),
        signerEdge('root-alice', ROOT, 'alice', 1),
        signerEdge('alice-carol', 'alice', 'carol', 1),
        signerEdge('bob-target', 'bob', 'target', 1),
      ],
      binds: [binding('carol', AVATAR, 'bob')],
    }

    spec('sideways 0 leaves the waiting avatar unbound', () => {
      expectReach(waiting, 'target', 0, false)
    })

    spec('sideways 1 binds the waiting avatar when the claim arrives', () => {
      expectReach(waiting, 'target', 1, true, 3)
    })
  })

  describe('an avatar subject names its npub', () => {
    const farClaim: Fixture = {
      edges: [
        avatarEdge('root-avatar', ROOT, AVATAR, 1),
        signerEdge('root-alice', ROOT, 'alice', 1),
        signerEdge('alice-carol', 'alice', 'carol', 1),
      ],
      binds: [binding('carol', AVATAR, 'bob')],
    }

    spec("from the asker's own bind at degree 0", () => {
      const fixture: Fixture = {
        edges: [avatarEdge('root-avatar', ROOT, AVATAR, 1)],
        binds: [binding(ROOT, AVATAR, 'bob')],
      }
      inBothOrders(fixture, (graph) => {
        const scores = entry.create().resolve(ROOT, AVATAR, options(graph, 0, { kind: AVATAR_TRUST_KIND }))
        const score = scores[0] as AvatarScore
        expect(score.count).toBe(1)
        expect(score.degree).toBe(1)
        expect(graph.nodesList[score.signerLink!.pIndex]?.id).toBe('bob')
        expect(score.signerLink).toMatchObject({ degree: 0, external: 1, votedCount: 1 })
      })
    })

    spec('stops at first evidence by default, so a farther claim is not seen', () => {
      inBothOrders(farClaim, (graph) => {
        const resolver = entry.create()
        const scores = resolver.resolve(ROOT, AVATAR, options(graph, 0, { kind: AVATAR_TRUST_KIND }))
        expect((scores[0] as AvatarScore).signerLink).toBeUndefined()
        expect(resolver.claimsFor(AVATAR)).toEqual([])
      })
    })

    spec("walks on with stopWhenFound false and records the claim at its author's degree", () => {
      avatars(farClaim, [AVATAR], 3, (views) => {
        const view = views[AVATAR]!
        expect(view.score).toMatchObject({ count: 1, degree: 1, connected: true })
        expect(view.signer).toBe('bob')
        expect(view.score?.signerLink).toMatchObject({ degree: 2, external: 1 })
        expect(view.tally).toEqual({ bob: 1 })
      })
    })

    spec("resolves an avatar nobody trusts yet from the network's claims", () => {
      const fixture: Fixture = {
        edges: [signerEdge('root-alice', ROOT, 'alice', 1)],
        binds: [binding('alice', AVATAR, 'bob')],
        nodes: [AVATAR],
      }
      avatars(fixture, [AVATAR], 2, (views) => {
        expect(views[AVATAR]!.score).toMatchObject({ count: 0, connected: false })
        expect(views[AVATAR]!.signer).toBe('bob')
      })
    })

    spec('a claim answers before a key that only the bio names', () => {
      const linked = 'y'.repeat(64)
      const fixture: Fixture = {
        edges: [avatarEdge('root-avatar', ROOT, AVATAR, 1), signerEdge('root-a1', ROOT, 'a1', 1)],
        binds: [binding('a1', AVATAR, 'x')],
        identityLinks: { [AVATAR]: linked },
      }
      avatars(fixture, [AVATAR], 2, (views) => {
        expect(views[AVATAR]!.signer).toBe('x')
        expect(views[AVATAR]!.verified).toBe(false)
      })
      // Still named for the panel when it is all there is.
      avatars({ ...fixture, binds: [] }, [AVATAR], 2, (views) => {
        expect(views[AVATAR]!.signer).toBe(linked)
        expect(views[AVATAR]!.verified).toBe(false)
      })
    })
  })

  // docs/binding-design.md § How strong a binding is. root trusts the avatar.
  // The avatar's key trusts target. Which evidence leads from one to the other?
  describe('the follow level decides which binding is a hop', () => {
    const key = 'c'.repeat(64)
    const levels = ['confirmed', 'own', 'network', 'bio'] as const
    const base: Fixture = {
      edges: [
        avatarEdge('root-avatar', ROOT, AVATAR, 1),
        signerEdge('root-alice', ROOT, 'alice', 1),
        signerEdge('key-target', key, 'target', 1),
      ],
    }
    const link = { [AVATAR]: key }
    const cases: [string, Fixture, readonly string[]][] = [
      ['bio and the key confirm each other', { ...base, identityLinks: link, binds: [binding(key, AVATAR, key)] }, levels],
      ["the asker's own claim", { ...base, binds: [binding(ROOT, AVATAR, key)] }, ['own', 'network', 'bio']],
      ['a claim by someone the asker trusts', { ...base, binds: [binding('alice', AVATAR, key)] }, ['network', 'bio']],
      ['the bio alone', { ...base, identityLinks: link }, ['bio']],
      ['the bio and a claim by a stranger', { ...base, identityLinks: link, binds: [binding('stranger', AVATAR, 'x')] }, ['bio']],
      ["the key's claim alone", { ...base, binds: [binding(key, AVATAR, key)] }, []],
    ]
    for (const [title, fixture, accepted] of cases) {
      spec(`${title}: ${accepted.join(', ') || 'never'}`, () => {
        inBothOrders(fixture, (graph) => {
          for (const sideways of [0, 1]) {
            const reached = levels.filter((follow) => {
              const scores = entry.create().resolve(ROOT, 'target', options(graph, sideways, {
                bindings: { follow, expand: { sideways } },
              }))
              return scores.some((row) => row.subject === 'target' && row.connected)
            })
            expect(reached).toEqual(accepted)
            // The default is `network`.
            const byDefault = entry.create().resolve(ROOT, 'target', options(graph, sideways))
            expect(byDefault.some((row) => row.connected)).toBe(accepted.includes('network'))
          }
        })
      })
    }

    spec('a bio is tried last, after claims made sideways in the same degree', () => {
      // alice binds a1 → bob, and bob binds the avatar → key. The bio says x.
      const fixture: Fixture = {
        edges: [...base.edges, avatarEdge('root-a1', ROOT, 'user:id:a1', 1)],
        binds: [binding('alice', 'user:id:a1', 'bob'), binding('bob', AVATAR, key)],
        identityLinks: { [AVATAR]: 'd'.repeat(64) },
      }
      inBothOrders(fixture, (graph) => {
        const scores = entry.create().resolve(ROOT, 'target', options(graph, 1, {
          bindings: { follow: 'bio', expand: { sideways: 1 } },
        }))
        expect(scores.some((row) => row.connected)).toBe(true)
      })
    })

    spec('a fake account does not borrow trust from the key in its bio', () => {
      // root trusts jack's key. bob is Neutral on the fake account.
      const fixture: Fixture = {
        edges: [
          signerEdge('root-jack', ROOT, key, 1),
          signerEdge('root-bob', ROOT, 'bob', 1),
          avatarEdge('bob-fake', 'bob', AVATAR, 0),
        ],
        identityLinks: link,
      }
      inBothOrders(fixture, (graph) => {
        const trustAt = (follow: 'network' | 'bio'): number => {
          const scores = entry.create().resolve(ROOT, AVATAR, options(graph, 1, {
            kind: AVATAR_TRUST_KIND,
            bindings: { follow, expand: { sideways: 1 } },
          }))
          return (scores.find((row) => row.subject === AVATAR) as AvatarScore).trust
        }
        expect(trustAt('network')).toBe(0)
        expect(trustAt('bio')).toBe(1)
      })
    })
  })

  // docs/binding-resolution.md § Scenarios, with the degrees set by the walk.
  describe('spec scenarios through the walk', () => {
    spec('scenario 1: one strong npub wins both avatars', () => {
      const fixture: Fixture = {
        edges: rootTrusts(['a1', 'a2', 'a3', 'a4', 'a5', 'a6']),
        binds: [
          ...bindsFrom(['a1', 'a2', 'a3', 'a4'], I1, 'p1'),
          ...bindsFrom(['a5', 'a6'], I1, 'p2'),
          ...bindsFrom(['a1', 'a2'], I2, 'p1'),
          binding('a3', I2, 'p2'),
        ],
        nodes: [I1, I2],
      }
      avatars(fixture, [I1, I2], 2, (views) => {
        expect(views[I1]).toMatchObject({ signer: 'p1', tally: { p1: 4, p2: 2 } })
        // p2 ↔ i2 stays in the tally. It loses on i2's own count.
        expect(views[I2]).toMatchObject({ signer: 'p1', tally: { p1: 2, p2: 1 } })
      })
    })

    spec('scenario 2: each avatar keeps its own winner', () => {
      const fixture: Fixture = {
        edges: rootTrusts(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7']),
        binds: [
          ...bindsFrom(['a1', 'a2', 'a3', 'a4'], I1, 'p1'),
          ...bindsFrom(['a5', 'a6'], I1, 'p2'),
          ...bindsFrom(['a1', 'a2'], I2, 'p1'),
          ...bindsFrom(['a3', 'a4', 'a5', 'a6', 'a7'], I2, 'p2'),
        ],
        nodes: [I1, I2],
      }
      avatars(fixture, [I1, I2], 2, (views) => {
        expect(views[I1]).toMatchObject({ signer: 'p1', tally: { p1: 4, p2: 2 } })
        expect(views[I2]).toMatchObject({ signer: 'p2', tally: { p1: 2, p2: 5 } })
      })
    })

    spec('scenario 3: a tie names no npub and keeps both rows', () => {
      const fixture: Fixture = {
        edges: rootTrusts(['a1', 'a2']),
        binds: [binding('a1', I1, 'p1'), binding('a2', I1, 'p2')],
        nodes: [I1],
      }
      avatars(fixture, [I1], 2, (views) => {
        expect(views[I1]!.signer).toBeUndefined()
        expect(views[I1]!.tally).toEqual({ p1: 1, p2: 1 })
      })
    })

    spec("scenario 4: the asker's degree-0 claim beats eight farther claims", () => {
      const far = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8']
      const fixture: Fixture = {
        edges: [
          signerEdge('root-m', ROOT, 'm', 1),
          ...far.map((author) => signerEdge(`m-${author}`, 'm', author, 1)),
        ],
        binds: [binding(ROOT, I1, 'p1'), ...bindsFrom(far, I1, 'p2'), ...bindsFrom(far, I2, 'p1')],
        nodes: [I1, I2],
      }
      avatars(fixture, [I1, I2], 3, (views) => {
        // The degree-2 slot is stored and adds nothing to i1.
        expect(views[I1]).toMatchObject({ signer: 'p1', tally: { p1: 1 }, stored: { p1: 0, p2: 2 } })
        // i2 has no degree-0 slot. Its nearest degree is 2.
        expect(views[I2]).toMatchObject({ signer: 'p1', tally: { p1: 8 }, stored: { p1: 2 } })
      })
    })

    spec('scenario 5: a later claim for a new npub stays unused', () => {
      const fixture: Fixture = {
        edges: rootTrusts(['a1']),
        binds: [binding(ROOT, I1, 'p1'), binding('a1', I1, 'p2')],
        nodes: [I1],
      }
      avatars(fixture, [I1], 2, (views) => {
        expect(views[I1]).toMatchObject({ signer: 'p1', tally: { p1: 1 }, stored: { p1: 0, p2: 1 } })
      })
    })

    spec('scenario 6: three authors on one npub beat one, and the losing row stays', () => {
      const fixture: Fixture = {
        edges: [avatarEdge('root-avatar', ROOT, AVATAR, 1), ...rootTrusts(['a1', 'a2', 'a3', 'a4'])],
        binds: [...bindsFrom(['a1', 'a2', 'a3'], AVATAR, 'x'), binding('a4', AVATAR, 'y')],
      }
      avatars(fixture, [AVATAR], 2, (views) => {
        expect(views[AVATAR]).toMatchObject({ signer: 'x', tally: { x: 3, y: 1 } })
      })
    })

    spec('scenario 7: a verified identity link ignores every other claim', () => {
      const p9 = '9'.repeat(64)
      const fixture: Fixture = {
        edges: rootTrusts(['a1']),
        binds: [binding(p9, I1, p9), binding(ROOT, I1, 'p1'), binding('a1', I1, 'p2')],
        nodes: [I1],
        identityLinks: { [I1]: p9 },
      }
      avatars(fixture, [I1], 2, (views) => {
        expect(views[I1]).toMatchObject({ signer: p9, verified: true, tally: {} })
      })
    })

    // docs/binding-resolution.md § The asker's own statement.
    const p9 = '9'.repeat(64)
    const own = (createdAt: number, pubkey: string): IBindingEvent => ({
      ...binding(ROOT, I1, pubkey),
      created_at: createdAt,
      ...(pubkey === '' ? { v: '-1' } : {}),
    })
    /** p9 confirmed I1 at time 5, and a1 names p2 for it. */
    const overruledBy = (statement: IBindingEvent, link = true): Fixture => ({
      edges: rootTrusts(['a1']),
      binds: [
        ...(link ? [{ ...binding(p9, I1, p9), created_at: 5 }] : []),
        binding('a1', I1, 'p2'),
        statement,
      ],
      nodes: [I1],
      ...(link ? { identityLinks: { [I1]: p9 } } : {}),
    })

    spec("the asker's newer claim overrules a verified pair", () => {
      avatars(overruledBy(own(6, 'p1')), [I1], 2, (views) => {
        expect(views[I1]).toMatchObject({ signer: 'p1', verified: false, tally: { p1: 1 } })
      })
    })

    spec("the asker's older or equally old claim does not", () => {
      for (const createdAt of [4, 5]) {
        avatars(overruledBy(own(createdAt, 'p1')), [I1], 2, (views) => {
          expect(views[I1]).toMatchObject({ signer: p9, verified: true, tally: {} })
        })
      }
    })

    spec('"no binding" by the asker names nobody, over the network and a verified pair', () => {
      avatars(overruledBy(own(1, ''), false), [I1], 2, (views) => {
        expect(views[I1]?.signer).toBeUndefined()
      })
      avatars(overruledBy(own(6, '')), [I1], 2, (views) => {
        expect(views[I1]?.signer).toBeUndefined()
      })
      avatars(overruledBy(own(4, '')), [I1], 2, (views) => {
        expect(views[I1]).toMatchObject({ signer: p9, verified: true })
      })
    })

    spec('a plain unbind only withdraws, and "no binding" by others adds nothing', () => {
      const withdrawn: IBindingEvent = { ...binding(ROOT, I1, ''), created_at: 6 }
      avatars(overruledBy(withdrawn), [I1], 2, (views) => {
        expect(views[I1]).toMatchObject({ signer: p9, verified: true })
      })
      const fixture: Fixture = {
        edges: rootTrusts(['a1', 'a2']),
        binds: [binding('a1', I1, 'p2'), { ...binding('a2', I1, ''), v: '-1' }],
        nodes: [I1],
      }
      avatars(fixture, [I1], 2, (views) => {
        expect(views[I1]).toMatchObject({ signer: 'p2', tally: { p2: 1 } })
      })
    })

    spec('scenario 8: a farther self-bind does not break a degree-1 tie', () => {
      const fixture: Fixture = {
        edges: [
          avatarEdge('root-avatar', ROOT, AVATAR, 1),
          ...rootTrusts(['a1', 'a2']),
          signerEdge('a1-x', 'a1', 'x', 1),
        ],
        binds: [binding('a1', AVATAR, 'x'), binding('a2', AVATAR, 'y'), binding('x', AVATAR, 'x')],
      }
      // x's own claim is at degree 2. It is stored, and the nearest degree decides.
      avatars(fixture, [AVATAR], 2, (views) => {
        expect(views[AVATAR]!.signer).toBeUndefined()
        expect(views[AVATAR]!.tally).toEqual({ x: 1, y: 1 })
      })
      avatars(fixture, [AVATAR], 3, (views) => {
        expect(views[AVATAR]!.signer).toBeUndefined()
        expect(views[AVATAR]!.tally).toEqual({ x: 1, y: 1 })
      })
    })
  })

  describe('a signer speaks once', () => {
    // bob is in the degree-1 layer and is also bound by the avatar in that
    // layer. bob's claim for a2 must be one vote, not two.
    spec('counts a signer once when it is both in the layer and bound by an avatar', () => {
      const fixture: Fixture = {
        edges: [
          ...rootTrusts(['alice', 'bob']),
          avatarEdge('root-a1', ROOT, 'user:id:a1', 1),
          avatarEdge('root-a2', ROOT, 'user:id:a2', 1),
        ],
        binds: [binding('alice', 'user:id:a1', 'bob'), binding('bob', 'user:id:a2', 'carol')],
      }
      inBothOrders(fixture, (graph) => {
        for (const sideways of [0, 1]) {
          const resolver = entry.create()
          resolver.resolveMulti(ROOT, ['user:id:a1'], options(graph, sideways, {
            kind: AVATAR_TRUST_KIND,
            stopWhenFound: false,
            maxDepth: 3,
          }))
          const rows = resolver.claimsFor('user:id:a2')
          expect(rows).toHaveLength(1)
          expect(rows[0]).toMatchObject({ external: 1, votedCount: 1 })
          expect(rows[0]!.authorIndexes).toEqual([graph.getNode('bob')!.index])
        }
      })
    })
  })

  it('lists only known gaps that name a case here', () => {
    expect([...gaps].filter((title) => !titles.has(title))).toEqual([])
  })
})
