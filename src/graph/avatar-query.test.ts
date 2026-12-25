/**
 * TrustQueryResult reads the AvatarScore the one walk already produced.
 * resolvedSigner is that score's signerLink. boundAvatars reads identityLinks.
 */
import { describe, expect, it } from 'vitest'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-32010'
import { CURATE_INFORMATION_CONTEXT } from '../shared/trust-context'
import { HeapTrustHarness, bindingRecord, trustRecord } from './heap-test-harness'
import { stepResolver } from './trust'
import { AvatarScore } from './trust/Score'
import type { TrustSubject } from './types'

const NOW = 10
const ROOT = 'root'
const ALICE = 'alice'
const avatar = 'user:id:7'

function user(id: string): TrustSubject {
  return { type: 'i', value: id }
}

function pubkey(id: string): TrustSubject {
  return { type: 'p', value: id }
}

describe('avatar scores on the trust query result', () => {
  it('returns the AvatarScore trust count and the signerLink pubkey', () => {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('root-neutral', ROOT, user(avatar), 0),
      trustRecord('alice-avatar', ALICE, user(avatar), 1),
    ])
    harness.trustGraph.setIdentityLink(avatar, ALICE)

    const scores = stepResolver.resolve(ROOT, avatar, {
      graph: harness.graph,
      format: 'statements',
      now: NOW,
      kind: AVATAR_TRUST_KIND,
      trustContext: CURATE_INFORMATION_CONTEXT,
      scoreContext: CURATE_INFORMATION_CONTEXT,
      followTrustThreshold: 75,
    })
    const avatarScore = scores.find((score) => score.subject === avatar)
    expect(avatarScore).toBeInstanceOf(AvatarScore)
    const scored = avatarScore as AvatarScore
    expect(scored.signerLink).toBeDefined()

    const result = harness.query({
      rootPubkey: ROOT,
      subject: user(avatar),
      now: NOW,
    })

    expect(result.subjectRole).toBe('avatar')
    expect(result.trust).toBe(scored.trust)
    expect(result.trust).toBeGreaterThan(0)
    expect(result.resolvedSigner).toBe(
      harness.graph.nodesList[scored.signerLink!.pIndex]!.id,
    )
    expect(result.resolvedSigner).toBe(ALICE)
  })

  it('includes an identity-link avatar on the signer result', () => {
    const linked = 'user:id:42'
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
    ])
    harness.trustGraph.setIdentityLink(linked, ALICE)

    const result = harness.query({
      rootPubkey: ROOT,
      subject: pubkey(ALICE),
      now: NOW,
    })

    expect(result.subjectRole).toBe('signer')
    expect(result.boundAvatars).toContain(linked)
    expect(result.resolvedSigner).toBeUndefined()
  })

  it('hops through an avatar that a later claim binds', () => {
    // root trusts the avatar directly. Only carol, two hops out, names its
    // npub. The avatar waits, carol's claim binds it to bob, and bob's trust
    // in target counts at degree 3. Sideways 0 would leave it unbound.
    const harness = new HeapTrustHarness([
      trustRecord('root-avatar', ROOT, user(avatar), 1),
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
      trustRecord('alice-carol', ALICE, pubkey('carol'), 1),
      trustRecord('bob-target', 'bob', pubkey('target'), 1),
    ])
    harness.trustGraph.applyBinding(bindingRecord('carol', avatar, 'bob'))

    const result = harness.query({ rootPubkey: ROOT, subject: pubkey('target'), now: NOW })

    expect(result.connected).toBe(true)
    expect(result.degree).toBe(3)
    expect(result.trust).toBe(1)
  })

  it('keeps subjectRole when the avatar walk finds nothing', () => {
    const harness = new HeapTrustHarness([
      trustRecord('root-alice', ROOT, pubkey(ALICE), 1),
    ])
    const result = harness.query({
      rootPubkey: ROOT,
      subject: user('user:id:9'),
      now: NOW,
    })
    expect(result.subjectRole).toBe('avatar')
    expect(result.trust).toBe(0)
    expect(result.distrust).toBe(0)
    expect(result.resolvedSigner).toBeUndefined()
    expect(result.resolution).toBe('none')
  })
})
