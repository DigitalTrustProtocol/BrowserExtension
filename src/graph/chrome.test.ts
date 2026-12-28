import { describe, expect, it } from 'vitest'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-37911'
import { verifiedTwitterIdForPubkey } from './chrome'
import { HeapTrustHarness } from './heap-test-harness'

const ALICE = 'a1'.repeat(32)
const BOB = 'b2'.repeat(32)
const AVATAR = 'user:id:7'

function bind(author: string, avatar: string, bound: string) {
  return {
    id: 'cc'.repeat(32),
    pubkey: author,
    created_at: 2,
    kind: BINDING_STATEMENT_KIND,
    addressKey: `${BINDING_STATEMENT_KIND}:${author}:${avatar}`,
    i: avatar,
    s: 'x.com',
    p: bound,
  }
}

describe('verifiedTwitterIdForPubkey', () => {
  it('names the X user when both sides name each other', () => {
    const { trustGraph, graph } = new HeapTrustHarness([])
    trustGraph.setIdentityLink(AVATAR, ALICE)
    trustGraph.applyBinding(bind(ALICE, AVATAR, ALICE))
    expect(verifiedTwitterIdForPubkey(graph, ALICE.toUpperCase())).toBe('7')
  })

  it('ignores a bio that names a key which never confirmed it', () => {
    const { trustGraph, graph } = new HeapTrustHarness([])
    trustGraph.setIdentityLink('user:id:666', ALICE)
    expect(verifiedTwitterIdForPubkey(graph, ALICE)).toBeUndefined()

    // The confirmed X user still wins with the false bio listed first.
    trustGraph.setIdentityLink(AVATAR, ALICE)
    trustGraph.applyBinding(bind(ALICE, AVATAR, ALICE))
    expect(verifiedTwitterIdForPubkey(graph, ALICE)).toBe('7')
  })

  it('ignores a claim another person made about the key', () => {
    const { trustGraph, graph } = new HeapTrustHarness([])
    trustGraph.setIdentityLink(AVATAR, ALICE)
    trustGraph.applyBinding(bind(BOB, AVATAR, ALICE))
    expect(verifiedTwitterIdForPubkey(graph, ALICE)).toBeUndefined()
  })
})
