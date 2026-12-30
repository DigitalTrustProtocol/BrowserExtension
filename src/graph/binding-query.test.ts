/**
 * QUERY_BINDING reads identityLinks, authorBindsAvatar, the trust walk's
 * resolvedSigner, and the claims recorded by that same walk.
 */
import { describe, expect, it } from 'vitest'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-37911'
import {
  executeAvatarSignerQuery,
  executeBindingQuery,
  executeSignerAvatarsQuery,
  executeSignerBindingsQuery,
} from './binding-query'
import { HeapTrustHarness, trustRecord } from './heap-test-harness'
import { stepResolver } from './trust'
import type { IBindingEvent } from './trust/types'
import type { TrustSubject } from './types'

const NOW = 10

function hex(n: number): string {
  return n.toString(16).padStart(64, '0')
}

const ROOT = hex(1)
const ALICE = hex(2)
const BOB = hex(3)
const AVATAR = 'user:id:7'

function user(id: string): TrustSubject {
  return { type: 'i', value: id }
}

function pubkey(id: string): TrustSubject {
  return { type: 'p', value: id }
}

function bind(
  author: string,
  avatar: string,
  bound: string,
  createdAt: number,
): IBindingEvent {
  return {
    id: `${createdAt}`.padStart(64, 'b'),
    pubkey: author,
    created_at: createdAt,
    kind: BINDING_STATEMENT_KIND,
    addressKey: `${BINDING_STATEMENT_KIND}:${author}:${avatar}`,
    i: avatar,
    s: 'x.com',
    p: bound,
  }
}

describe('executeBindingQuery', () => {
  it('offers the people the asker trusts in the context of the query', () => {
    const context = 'rate:information'
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1, { context }),
      trustRecord('root-bob', ROOT, pubkey(BOB), -1, { context }),
    ])
    const result = executeBindingQuery(
      harness.graph,
      stepResolver,
      { rootPubkey: ROOT, subject: user(AVATAR), context, now: NOW },
      harness.graphVersion,
      ROOT,
    )
    expect(result.networkSigners).toEqual([ROOT, ALICE])
  })

  it('marks a self-bound identity link verified and omits the tally', () => {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
      trustRecord('alice-avatar', ALICE, user(AVATAR), 1),
    ])
    harness.trustGraph.setIdentityLink(AVATAR, ALICE)
    expect(
      harness.trustGraph.applyBinding(bind(ALICE, AVATAR, ALICE, 2)),
    ).toBe(true)

    const result = executeBindingQuery(
      harness.graph,
      stepResolver,
      {
        rootPubkey: ROOT,
        subject: user(AVATAR),
        now: NOW,
      },
      harness.graphVersion,
      ROOT,
    )

    expect(result.identityLink).toBe(ALICE)
    expect(result.verified).toBe(true)
    expect(result.tally).toBeUndefined()
    expect(result.pairs).toEqual([
      expect.objectContaining({
        pubkey: ALICE,
        active: true,
        own: false,
      }),
    ])
    expect(result.pairs?.[0]?.authors).toContain(ALICE)
    expect(result.pairs?.[0]?.count).toBeGreaterThan(0)
  })

  it('reads tally rows from the walk when the identity link is empty', () => {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('root-bob', ROOT, pubkey(BOB), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
      trustRecord('alice-avatar', ALICE, user(AVATAR), 1),
    ])
    expect(
      harness.trustGraph.applyBinding(bind(ALICE, AVATAR, ALICE, 3)),
    ).toBe(true)
    expect(
      harness.trustGraph.applyBinding(bind(BOB, AVATAR, BOB, 4)),
    ).toBe(true)
    expect(
      harness.trustGraph.applyBinding(bind(ROOT, AVATAR, ALICE, 5)),
    ).toBe(true)

    const result = executeBindingQuery(
      harness.graph,
      stepResolver,
      {
        rootPubkey: ROOT,
        subject: user(AVATAR),
        now: NOW,
      },
      harness.graphVersion,
      ROOT,
    )

    expect(result.identityLink).toBe('')
    expect(result.verified).toBe(false)
    expect(result.yours).toMatchObject({ pubkey: ALICE })
    // The asker's claim is degree 0. ALICE and BOB each bind themselves at
    // degree 1, so neither votes (binding-resolution.md § 8).
    expect(result.tally).toEqual([
      { pubkey: ALICE, count: 1, selfBind: true, degree: 0 },
    ])
    expect(result.resolvedSigner).toBe(ALICE)
    expect(result.others).toBeUndefined()
  })

  it("makes the asker's own claim active over a key only the bio names", () => {
    const harness = new HeapTrustHarness([trustRecord('root-avatar', ROOT, user(AVATAR), 1)])
    harness.trustGraph.setIdentityLink(AVATAR, BOB)
    harness.trustGraph.applyBinding(bind(ROOT, AVATAR, ALICE, 5))

    const result = executeBindingQuery(
      harness.graph,
      stepResolver,
      { rootPubkey: ROOT, subject: user(AVATAR), now: NOW },
      harness.graphVersion,
      ROOT,
    )

    expect(result).toMatchObject({ identityLink: BOB, verified: false, resolvedSigner: ALICE })
    expect(result.pairs?.map(({ pubkey, active }) => ({ pubkey, active }))).toEqual([
      { pubkey: ALICE, active: true },
      { pubkey: BOB, active: false },
    ])
    expect(result.tally).toEqual([{ pubkey: ALICE, count: 1, selfBind: false, degree: 0 }])
  })

  it('copies resolvedSigner from the avatar walk', () => {
    const root = 'root'
    const alice = 'alice'
    const avatar = 'user:id:7'
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', root, pubkey(alice), 1),
      trustRecord('root-neutral', root, user(avatar), 0),
      trustRecord('alice-avatar', alice, user(avatar), 1),
    ])
    harness.trustGraph.setIdentityLink(avatar, alice)
    const result = executeBindingQuery(
      harness.graph,
      stepResolver,
      {
        rootPubkey: root,
        subject: user(avatar),
        now: NOW,
      },
      harness.graphVersion,
      root,
    )
    expect(result.resolvedSigner).toBe(alice)
    expect(result.identityLink).toBe(alice)
    expect(result.verified).toBe(false)
  })

  it('reads a claim one degree past the degree the avatar is found', () => {
    // root trusts the avatar, so the trust walk finds it at degree 1. ALICE's
    // claim is recorded one degree later. The walk goes on to read it.
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
    ])
    harness.trustGraph.applyBinding(bind(ALICE, AVATAR, BOB, 3))

    const result = executeBindingQuery(
      harness.graph,
      stepResolver,
      { rootPubkey: ROOT, subject: user(AVATAR), now: NOW },
      harness.graphVersion,
      ROOT,
    )

    expect(result.resolvedSigner).toBe(BOB)
    expect(result.tally).toEqual([{ pubkey: BOB, count: 1, selfBind: false, degree: 1 }])
    expect(result.pairs).toEqual([
      { pubkey: BOB, count: 1, authors: [ALICE], own: false, active: true },
    ])
  })

  it('lists every pair the walk recorded, and the nearest degree decides', () => {
    // ALICE (degree 1) names BOB. CAROL and DAVE (degree 2) name EVE. EVE has
    // more authors, but only the nearest degree votes.
    const CAROL = hex(4)
    const DAVE = hex(5)
    const EVE = hex(6)
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('alice-carol', ALICE, pubkey(CAROL), 1),
      trustRecord('alice-dave', ALICE, pubkey(DAVE), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
    ])
    harness.trustGraph.applyBinding(bind(ALICE, AVATAR, BOB, 3))
    harness.trustGraph.applyBinding(bind(CAROL, AVATAR, EVE, 4))
    harness.trustGraph.applyBinding(bind(DAVE, AVATAR, EVE, 5))

    const result = executeBindingQuery(
      harness.graph,
      stepResolver,
      { rootPubkey: ROOT, subject: user(AVATAR), now: NOW },
      harness.graphVersion,
      ROOT,
    )

    expect(result.resolvedSigner).toBe(BOB)
    expect(result.tally).toEqual([{ pubkey: BOB, count: 1, selfBind: false, degree: 1 }])
    expect(
      result.pairs?.map((row) => ({ ...row, authors: [...row.authors].sort() })),
    ).toEqual([
      { pubkey: EVE, count: 2, authors: [CAROL, DAVE], own: false, active: false },
      { pubkey: BOB, count: 1, authors: [ALICE], own: false, active: true },
    ])
  })
})

describe('executeSignerBindingsQuery', () => {
  const CAROL = hex(4)
  const DAVE = hex(5)
  const EVE = hex(6)
  const STRANGER = hex(9)
  const AVATAR2 = 'user:id:8'

  /** stepResolver, counting the walks it starts. */
  function countingResolver() {
    const counter = {
      walks: 0,
      name: stepResolver.name,
      resolve(...args: Parameters<typeof stepResolver.resolve>) {
        counter.walks += 1
        return stepResolver.resolve(...args)
      },
      resolveMulti(...args: Parameters<typeof stepResolver.resolveMulti>) {
        counter.walks += 1
        return stepResolver.resolveMulti(...args)
      },
      claimsFor: (id: string) => stepResolver.claimsFor(id),
      recordedClaims: (id: string) => stepResolver.recordedClaims(id),
      followedSigner: (id: string) => stepResolver.followedSigner(id),
    }
    return counter
  }

  function signerBindings(harness: HeapTrustHarness, signer: string) {
    const resolver = countingResolver()
    const result = executeSignerBindingsQuery(harness.graph, resolver, {
      rootPubkey: ROOT,
      subject: pubkey(signer),
      now: NOW,
    }, ROOT)
    return { avatars: result.avatars, walks: resolver.walks }
  }

  it('returns nothing and does not walk when nothing names the signer', () => {
    const harness = new HeapTrustHarness([trustRecord('root-alice', ROOT, pubkey(ALICE), 1)])

    expect(signerBindings(harness, BOB)).toEqual({ avatars: [], walks: 0 })
  })

  it('lists an identity-link avatar without a walk', () => {
    const harness = new HeapTrustHarness([trustRecord('root-alice', ROOT, pubkey(ALICE), 1)])
    harness.graph.setIdentityLink(AVATAR, BOB)

    expect(signerBindings(harness, BOB)).toEqual({
      avatars: [{ avatar: AVATAR, count: 0, verified: false }],
      walks: 0,
    })
  })

  it('lists the avatars trusted claims bind to the signer, in one walk, highest count first', () => {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('root-dave', ROOT, pubkey(DAVE), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
      trustRecord('root-avatar2', ROOT, user(AVATAR2), 1),
    ])
    harness.trustGraph.applyBinding(bind(ALICE, AVATAR2, BOB, 3))
    harness.trustGraph.applyBinding(bind(ALICE, AVATAR, BOB, 4))
    harness.trustGraph.applyBinding(bind(DAVE, AVATAR, BOB, 5))

    expect(signerBindings(harness, BOB)).toEqual({
      avatars: [
        { avatar: AVATAR, count: 2, verified: false },
        { avatar: AVATAR2, count: 1, verified: false },
      ],
      walks: 1,
    })
    expect(signerBindings(harness, ALICE).avatars).toEqual([])
  })

  it('says which avatars the operator bound to the signer', () => {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
      trustRecord('root-avatar2', ROOT, user(AVATAR2), 1),
    ])
    harness.trustGraph.applyBinding(bind(ROOT, AVATAR, BOB, 3))
    harness.trustGraph.applyBinding(bind(ALICE, AVATAR2, BOB, 4))

    expect(signerBindings(harness, BOB).avatars).toEqual([
      { avatar: AVATAR, count: 1, verified: false, own: true },
      { avatar: AVATAR2, count: 1, verified: false },
    ])
  })

  it('reads a claim past the degree where the avatar is found', () => {
    // root trusts the avatar (degree 1). CAROL's claim is two hops out.
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('alice-carol', ALICE, pubkey(CAROL), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
    ])
    harness.trustGraph.applyBinding(bind(CAROL, AVATAR, BOB, 3))

    expect(signerBindings(harness, BOB).avatars).toEqual([
      { avatar: AVATAR, count: 1, verified: false },
    ])
  })

  it('omits an avatar whose nearest claim names another npub', () => {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('alice-carol', ALICE, pubkey(CAROL), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
    ])
    harness.trustGraph.applyBinding(bind(ALICE, AVATAR, BOB, 3))
    harness.trustGraph.applyBinding(bind(CAROL, AVATAR, EVE, 4))

    expect(signerBindings(harness, EVE)).toEqual({ avatars: [], walks: 1 })
    expect(signerBindings(harness, BOB).avatars).toEqual([
      { avatar: AVATAR, count: 1, verified: false },
    ])
  })

  it('omits a claim from outside the trusted network', () => {
    const harness = new HeapTrustHarness([trustRecord('root-avatar', ROOT, user(AVATAR), 1)])
    harness.trustGraph.applyBinding(bind(STRANGER, AVATAR, BOB, 3))

    expect(signerBindings(harness, BOB)).toEqual({ avatars: [], walks: 1 })
  })

  it('lets a trusted claim win over a bio that names another npub', () => {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
    ])
    harness.graph.setIdentityLink(AVATAR, CAROL)
    harness.trustGraph.applyBinding(bind(ALICE, AVATAR, BOB, 3))

    expect(signerBindings(harness, BOB).avatars).toEqual([
      { avatar: AVATAR, count: 1, verified: false },
    ])
    expect(signerBindings(harness, CAROL).avatars).toEqual([])
  })

  it("marks a verified pair and counts the signer's own claim", () => {
    const harness = new HeapTrustHarness([trustRecord('root-avatar', ROOT, user(AVATAR), 1)])
    harness.graph.setIdentityLink(AVATAR, BOB)
    harness.trustGraph.applyBinding(bind(BOB, AVATAR, BOB, 3))

    expect(signerBindings(harness, BOB).avatars).toEqual([
      { avatar: AVATAR, count: 1, verified: true },
    ])
  })
})

describe('X users shown in place of keys', () => {
  const CAROL = hex(4)
  const STRANGER = hex(9)
  const VERIFIED = 'user:id:21'
  const CLAIMED = 'user:id:22'
  const BIO_ONLY = 'user:id:23'

  /** ALICE self-binds a bio, ALICE claims BOB's X user, only a bio names CAROL. */
  function network() {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('root-verified', ROOT, user(VERIFIED), 1),
      trustRecord('root-claimed', ROOT, user(CLAIMED), 1),
      trustRecord('root-bio', ROOT, user(BIO_ONLY), 1),
    ])
    harness.trustGraph.setIdentityLink(VERIFIED, ALICE)
    harness.trustGraph.setIdentityLink(BIO_ONLY, CAROL)
    harness.trustGraph.applyBinding(bind(ALICE, VERIFIED, ALICE, 2))
    harness.trustGraph.applyBinding(bind(ALICE, CLAIMED, BOB, 3))
    return harness
  }
  const query = (bindingFollow?: 'bio') => ({
    rootPubkey: ROOT,
    subject: pubkey(ROOT),
    now: NOW,
    ...(bindingFollow ? { bindingFollow } : {}),
  })

  it('takes a verified pair or a trusted claim, and not a bio alone', () => {
    const harness = network()
    const ask = (follow?: 'bio') =>
      Object.fromEntries(
        executeSignerAvatarsQuery(harness.graph, stepResolver, query(follow), [
          ALICE,
          BOB,
          CAROL,
        ]),
      )
    expect(ask()).toEqual({ [ALICE]: [VERIFIED], [BOB]: [CLAIMED] })
    expect(ask('bio')).toEqual({
      [ALICE]: [VERIFIED],
      [BOB]: [CLAIMED],
      [CAROL]: [BIO_ONLY],
    })
  })

  it('uses a trusted claim for an X user nobody has rated', () => {
    const harness = network()
    const unrated = 'user:id:24'
    harness.trustGraph.applyBinding(bind(ALICE, unrated, CAROL, 4))
    expect(
      Object.fromEntries(
        executeSignerAvatarsQuery(harness.graph, stepResolver, query(), [CAROL]),
      ),
    ).toEqual({ [CAROL]: [unrated] })

    const panel = network()
    panel.trustGraph.applyBinding(bind(ALICE, unrated, CAROL, 4))
    const result = executeBindingQuery(
      panel.graph,
      stepResolver,
      { ...query(), subject: user(unrated) },
      1,
      ROOT,
    )
    expect(result.resolvedSigner).toBe(CAROL)
  })

  it('ignores a claim from outside the trusted network', () => {
    const harness = network()
    harness.trustGraph.applyBinding(bind(STRANGER, BIO_ONLY, STRANGER, 4))
    expect(
      executeSignerAvatarsQuery(harness.graph, stepResolver, query(), [
        STRANGER,
      ]).size,
    ).toBe(0)
  })

  it('finds the key behind an X user by the same rule', () => {
    const harness = network()
    const signer = (avatar: string, follow?: 'bio') =>
      executeAvatarSignerQuery(harness.graph, stepResolver, query(follow), avatar)
    expect(signer(VERIFIED)).toBe(ALICE)
    expect(signer(CLAIMED)).toBe(BOB)
    expect(signer(BIO_ONLY)).toBeUndefined()
    expect(signer(BIO_ONLY, 'bio')).toBe(CAROL)
    expect(signer('user:id:99')).toBeUndefined()
  })
})

describe('executeBindingQuery, the asker\'s own statement', () => {
  const CAROL = hex(4)

  /** ALICE is confirmed by both sides at time 5. ROOT then speaks. */
  function ask(own?: IBindingEvent) {
    const harness = new HeapTrustHarness([
      trustRecord('root-avatar', ROOT, user(AVATAR), 1),
    ])
    harness.trustGraph.setIdentityLink(AVATAR, ALICE)
    harness.trustGraph.applyBinding(bind(ALICE, AVATAR, ALICE, 5))
    harness.trustGraph.applyBinding(bind(CAROL, AVATAR, CAROL, 5))
    if (own) harness.trustGraph.applyBinding(own)
    const query = { rootPubkey: ROOT, subject: user(AVATAR), now: NOW }
    return {
      result: executeBindingQuery(
        harness.graph,
        stepResolver,
        query,
        harness.graphVersion,
        ROOT,
      ),
      avatarsOf: (key: string) =>
        executeSignerBindingsQuery(harness.graph, stepResolver, {
          ...query,
          subject: pubkey(key),
        }, ROOT).avatars.map((row) => row.avatar),
      signer: executeAvatarSignerQuery(harness.graph, stepResolver, query, AVATAR),
    }
  }
  const none = (createdAt: number): IBindingEvent => ({
    ...bind(ROOT, AVATAR, '', createdAt),
    v: '0',
  })
  const active = (result: { pairs?: readonly { active: boolean; pubkey: string }[] }) =>
    result.pairs?.filter((row) => row.active).map((row) => row.pubkey)

  it('lists the keys that name the account themselves', () => {
    const { result } = ask()
    expect(result.selfClaims?.toSorted()).toEqual([ALICE, CAROL])
    expect(result.overruled).toBeUndefined()
    expect(result.none).toBeUndefined()
  })

  it('uses a newer claim instead of the verified pair', () => {
    const { result, avatarsOf, signer } = ask(bind(ROOT, AVATAR, BOB, 6))
    expect(result).toMatchObject({
      verified: true,
      overruled: true,
      resolvedSigner: BOB,
      yours: { pubkey: BOB },
    })
    expect(active(result)).toEqual([BOB])
    expect(signer).toBe(BOB)
    expect(avatarsOf(BOB)).toEqual([AVATAR])
    expect(avatarsOf(ALICE)).toEqual([])
  })

  it('keeps the verified pair when the claim is older or names the same key', () => {
    const older = ask(bind(ROOT, AVATAR, BOB, 4)).result
    expect(older).toMatchObject({ verified: true, yours: { pubkey: BOB } })
    expect(older.overruled).toBeUndefined()
    expect(active(older)).toEqual([ALICE])
    const same = ask(bind(ROOT, AVATAR, ALICE, 6)).result
    expect(same.overruled).toBeUndefined()
    expect(active(same)).toEqual([ALICE])
  })

  it('connects nobody after "no binding", until the account confirms later', () => {
    const removed = ask(none(6))
    expect(removed.result).toMatchObject({
      overruled: true,
      none: { active: true, createdAt: 6 },
    })
    expect(removed.result.resolvedSigner).toBeUndefined()
    expect(removed.result.yours).toBeUndefined()
    expect(active(removed.result)).toEqual([])
    expect(removed.signer).toBeUndefined()
    expect(removed.avatarsOf(ALICE)).toEqual([])

    const outdated = ask(none(4))
    expect(outdated.result.none).toMatchObject({ active: false })
    expect(active(outdated.result)).toEqual([ALICE])
    expect(outdated.avatarsOf(ALICE)).toEqual([AVATAR])
  })
})
