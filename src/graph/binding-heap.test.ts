import { describe, expect, it } from 'vitest'
import { emptyNEventColumns } from '../lib/nostr/nip32009'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-32010'
import type { EventRecord } from '../storage/types'
import { Graph } from './trust/Graph'

const author = 'a'.repeat(64)
const avatar = 'user:id:11348282'
const npub = 'b'.repeat(64)

function binding(pubkey: string, createdAt: number): EventRecord {
  return {
    ...emptyNEventColumns(),
    id: `${createdAt}`.padStart(64, '0'),
    pubkey: author,
    created_at: createdAt,
    kind: BINDING_STATEMENT_KIND,
    tags: [],
    content: '',
    sig: '',
    firstSeenAt: 0,
    addressKey: `${BINDING_STATEMENT_KIND}:${author}:slot`,
    i: avatar,
    s: 'x.com',
    p: pubkey,
  }
}

describe('kind 32011 heap bindings', () => {
  it('indexes an active bind on the author and drops the index on unbind', () => {
    const graph = new Graph()
    expect(graph.applyBinding(binding(npub, 1))).toBe(true)
    const node = graph.getNode(author)
    expect(node?.bindings?.size).toBe(1)
    const index = [...(node?.bindings ?? [])][0]
    expect(graph.bindingsList[index ?? -1]?.p).toBe(npub)

    expect(graph.applyBinding(binding('', 2))).toBe(true)
    expect(node?.bindings?.size).toBe(0)
    expect(graph.bindingsList[index ?? -1]?.p).toBe('')
    expect(graph.getNode(avatar)).toBeNull()
  })

  it('keeps an avatar trust edge off the hop kind', () => {
    const graph = new Graph()
    const edge: EventRecord = {
      ...emptyNEventColumns(),
      id: '1'.repeat(64),
      pubkey: author,
      created_at: 1,
      kind: AVATAR_TRUST_KIND,
      tags: [],
      content: '',
      sig: '',
      firstSeenAt: 0,
      addressKey: `${AVATAR_TRUST_KIND}:${author}:slot`,
      i: avatar,
      s: 'x.com',
      c: 'curate:information',
      v: '1',
      delegated: true,
    }
    expect(graph.applyTrustEvent(edge)).toBe(true)
    expect(graph.out(author, { kind: AVATAR_TRUST_KIND, context: 'curate:information' })).toHaveLength(1)
    expect(graph.out(author, { context: 'curate:information' })).toHaveLength(0)
  })
})
