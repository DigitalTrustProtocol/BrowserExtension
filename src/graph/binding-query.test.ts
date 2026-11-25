/**
 * QUERY_BINDING reads identityLinks, authorBindsAvatar, the trust walk's
 * resolvedSigner, and Bindings.claims on that same ScoreResolver.
 */
import { describe, expect, it } from 'vitest'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import { executeBindingQuery } from './binding-query'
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
    expect(result.tally).toEqual([
      { pubkey: ALICE, count: 1, selfBind: false, degree: 1 },
    ])
    expect(result.others).toBeUndefined()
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
})
