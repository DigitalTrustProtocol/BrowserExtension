/**
 * ScoreResolver walk: signers, avatars with no binding, and avatars whose
 * kind 32011 pulls a signer. `bindings.expand.sideways` keeps an avatar that
 * has no signer yet so the next degree can bind it from a sibling signer.
 */
import { describe, expect, it } from 'vitest'
import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-32009'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-32010'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import type { EventRecord } from '../storage/types'
import { Graph } from './trust/Graph'
import type { IBindingEvent } from './trust/types'
import { ScoreResolver } from './trust/ScoreResolver'
import type { Score } from './trust/Score'
import type { TrustValue } from './types'

const NOW = 10
const ROOT = 'root'

function signerEdge(
  id: string,
  from: string,
  to: string,
  value: TrustValue,
): EventRecord {
  return {
    id,
    pubkey: from,
    created_at: 1,
    kind: TRUST_STATEMENT_KIND,
    tags: [],
    content: '',
    sig: '',
    firstSeenAt: 0,
    addressKey: `${TRUST_STATEMENT_KIND}:${from}:${id}`,
    subject: to,
    subjectType: 'p',
    c_tag: '',
    nValue: value,
  }
}

function avatarEdge(
  id: string,
  from: string,
  avatar: string,
  value: TrustValue,
): EventRecord {
  return {
    id,
    pubkey: from,
    created_at: 1,
    kind: AVATAR_TRUST_KIND,
    tags: [],
    content: '',
    sig: '',
    firstSeenAt: 0,
    addressKey: `${AVATAR_TRUST_KIND}:${from}:${id}`,
    subject: avatar,
    subjectType: 'i',
    scope: 'x.com',
    c_tag: '',
    nValue: value,
    ...(value === 1 ? { delegate: true } : {}),
  }
}

function binding(author: string, avatar: string, pubkey: string): IBindingEvent {
  return {
    id: `bind-${author}-${avatar}-${pubkey}`,
    pubkey: author,
    created_at: 1,
    kind: BINDING_STATEMENT_KIND,
    addressKey: `${BINDING_STATEMENT_KIND}:${author}:${avatar}`,
    subject: avatar,
    subjectType: 'i',
    scope: 'x.com',
    boundPubkey: pubkey,
  }
}

function graphOf(
  edges: EventRecord[],
  binds: IBindingEvent[] = [],
): Graph {
  const graph = new Graph()
  for (const edge of edges) graph.applyTrustEvent(edge)
  for (const row of binds) graph.applyBinding(row)
  return graph
}

function scoreOf(
  graph: Graph,
  subject: string,
  sideways = 0,
): Score | undefined {
  const scores = new ScoreResolver().resolve(ROOT, subject, {
    graph,
    format: 'default',
    followTrustThreshold: 1,
    now: NOW,
    maxDepth: 6,
    trustContext: '',
    scoreContext: '',
    bindings: { expand: { sideways } },
  })
  return scores.find((row) => row.subject === subject)
}

function expectReach(
  graph: Graph,
  subject: string,
  sideways: number,
  connected: boolean,
  degree = 0,
): void {
  const score = scoreOf(graph, subject, sideways)
  expect(score?.connected ?? false).toBe(connected)
  expect(score?.count ?? 0).toBe(connected ? 1 : 0)
  if (connected) expect(score?.degree).toBe(degree)
}

describe('ScoreResolver signers only', () => {
  const chain = graphOf([
    signerEdge('root-alice', ROOT, 'alice', 1),
    signerEdge('alice-bob', 'alice', 'bob', 1),
    signerEdge('root-neve', ROOT, 'neve', -1),
    signerEdge('neve-carol', 'neve', 'carol', 1),
    signerEdge('root-nil', ROOT, 'nil', 0),
    signerEdge('nil-dave', 'nil', 'dave', 1),
  ])

  it('reaches a direct signer and a two-hop signer', () => {
    expectReach(chain, 'alice', 0, true, 1)
    expectReach(chain, 'bob', 0, true, 2)
  })

  it('does not hop a distrusted or neutral signer', () => {
    expectReach(chain, 'neve', 0, true, 1)
    expectReach(chain, 'carol', 0, false)
    expectReach(chain, 'dave', 0, false)
  })

  it('keeps the same signer result when sideways expand is on', () => {
    expectReach(chain, 'bob', 1, true, 2)
    expectReach(chain, 'carol', 1, false)
  })
})

describe('ScoreResolver avatars with no binding', () => {
  // root -32010-> avatar, and bob (never introduced) trusts target.
  const lone = graphOf([
    avatarEdge('root-avatar', ROOT, 'user:id:avatar', 1),
    signerEdge('bob-target', 'bob', 'target', 1),
  ])

  // root -32009-> alice -32010-> avatar. Still no 32011.
  const viaSigner = graphOf([
    signerEdge('root-alice', ROOT, 'alice', 1),
    avatarEdge('alice-avatar', 'alice', 'user:id:avatar', 1),
    signerEdge('bob-target', 'bob', 'target', 1),
  ])

  it.each([0, 1])('sideways %i does not walk past an unbound avatar', (sideways) => {
    expectReach(lone, 'target', sideways, false)
    expectReach(viaSigner, 'target', sideways, false)
  })

  it.each([0, 1])('sideways %i does not hop a distrusted avatar', (sideways) => {
    const graph = graphOf([
      avatarEdge('root-avatar', ROOT, 'user:id:avatar', -1),
      signerEdge('bob-target', 'bob', 'target', 1),
    ], [binding(ROOT, 'user:id:avatar', 'bob')])
    expectReach(graph, 'target', sideways, false)
  })
})

describe('ScoreResolver avatar binding pulls a signer down', () => {
  // alice is already in the walk and publishes the bind, so the avatar
  // learns bob while alice is expanded. bob is not reached any other way.
  const fromVisitedAuthor = graphOf(
    [
      signerEdge('root-alice', ROOT, 'alice', 1),
      avatarEdge('alice-avatar', 'alice', 'user:id:avatar', 1),
      signerEdge('bob-target', 'bob', 'target', 1),
    ],
    [binding('alice', 'user:id:avatar', 'bob')],
  )

  it.each([0, 1])(
    'sideways %i expands bob when the visited author already bound the avatar',
    (sideways) => {
      expectReach(fromVisitedAuthor, 'target', sideways, true, 4)
    },
  )

  // The bind author is a sibling discovered in the same expand as the avatar.
  // The bind is not loaded until the next degree, so the avatar has to stay
  // in the frontier (sideways) or the pull never happens.
  const fromSibling = graphOf(
    [
      signerEdge('root-alice', ROOT, 'alice', 1),
      avatarEdge('root-avatar', ROOT, 'user:id:avatar', 1),
      signerEdge('bob-target', 'bob', 'target', 1),
    ],
    [binding('alice', 'user:id:avatar', 'bob')],
  )

  it('sideways off drops the unbound avatar before the sibling bind is loaded', () => {
    expectReach(fromSibling, 'target', 0, false)
  })

  it('sideways on keeps the avatar and the next bind pulls bob', () => {
    expectReach(fromSibling, 'target', 1, true, 3)
  })

  // carol, further along, is the one who binds the avatar. She has to be
  // reached on her own, and the avatar has to still be in the frontier.
  const fromLaterAuthor = graphOf(
    [
      signerEdge('root-alice', ROOT, 'alice', 1),
      signerEdge('alice-carol', 'alice', 'carol', 1),
      avatarEdge('alice-avatar', 'alice', 'user:id:avatar', 1),
      signerEdge('bob-target', 'bob', 'target', 1),
    ],
    [binding('carol', 'user:id:avatar', 'bob')],
  )

  it('sideways off never sees the later author bind', () => {
    expectReach(fromLaterAuthor, 'target', 0, false)
  })

  it('sideways on waits for the later author, then pulls bob', () => {
    expectReach(fromLaterAuthor, 'target', 1, true, 4)
  })

  it('a self-bind by bob pulls bob once bob is visited, with or without sideways', () => {
    const graph = graphOf(
      [
        signerEdge('root-bob', ROOT, 'bob', 1),
        signerEdge('bob-target', 'bob', 'target', 1),
        avatarEdge('bob-avatar', 'bob', 'user:id:avatar', 1),
      ],
      [binding('bob', 'user:id:avatar', 'bob')],
    )
    expectReach(graph, 'target', 0, true, 2)
    expectReach(graph, 'target', 1, true, 2)
  })
})

describe('ScoreResolver avatar stops when the signer is already in the walk', () => {
  // bob is reached from root. The avatar also names bob. target is bob's
  // hop, so it is found on bob's own expansion. late is not bob's hop.
  function alreadyIn(sideways: number) {
    const graph = graphOf(
      [
        signerEdge('root-bob', ROOT, 'bob', 1),
        signerEdge('root-alice', ROOT, 'alice', 1),
        signerEdge('bob-target', 'bob', 'target', 1),
        signerEdge('late-secret', 'late', 'secret', 1),
        avatarEdge('alice-avatar', 'alice', 'user:id:avatar', 1),
      ],
      [binding('alice', 'user:id:avatar', 'bob')],
    )
    expectReach(graph, 'target', sideways, true, 2)
    expectReach(graph, 'secret', sideways, false)
  }

  it('sideways off still uses the signer already expanded', () => {
    alreadyIn(0)
  })

  it('sideways on does not open a second walk from the avatar', () => {
    alreadyIn(1)
  })

  it('no binding stops at the avatar the same way', () => {
    const graph = graphOf([
      signerEdge('root-bob', ROOT, 'bob', 1),
      signerEdge('bob-target', 'bob', 'target', 1),
      signerEdge('late-secret', 'late', 'secret', 1),
      avatarEdge('root-avatar', ROOT, 'user:id:avatar', 1),
    ])
    for (const sideways of [0, 1]) {
      expectReach(graph, 'target', sideways, true, 2)
      expectReach(graph, 'secret', sideways, false)
    }
  })
})

describe('ScoreResolver mixed avatar and signer hops', () => {
  it.each([0, 1])(
    'sideways %i follows the bound avatar and ignores the unbound one',
    (sideways) => {
      const graph = graphOf(
        [
          signerEdge('root-alice', ROOT, 'alice', 1),
          avatarEdge('alice-bound', 'alice', 'user:id:bound', 1),
          avatarEdge('alice-free', 'alice', 'user:id:free', 1),
          signerEdge('bob-bound-target', 'bob', 'bound-target', 1),
          signerEdge('free-target-edge', 'free-signer', 'free-target', 1),
        ],
        [binding('alice', 'user:id:bound', 'bob')],
      )
      expectReach(graph, 'bound-target', sideways, true, 4)
      expectReach(graph, 'free-target', sideways, false)
    },
  )

  it.each([0, 1])(
    'sideways %i keeps the shorter signer degree when an avatar names the same signer',
    (sideways) => {
      const graph = graphOf(
        [
          signerEdge('root-bob', ROOT, 'bob', 1),
          signerEdge('bob-target', 'bob', 'target', 1),
          signerEdge('root-alice', ROOT, 'alice', 1),
          signerEdge('alice-carol', 'alice', 'carol', 1),
          avatarEdge('carol-avatar', 'carol', 'user:id:avatar', 1),
        ],
        [binding('carol', 'user:id:avatar', 'bob')],
      )
      expectReach(graph, 'target', sideways, true, 2)
    },
  )
})
