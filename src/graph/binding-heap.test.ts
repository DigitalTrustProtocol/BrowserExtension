import { describe, expect, it } from 'vitest'
import { emptyNEventColumns } from '../lib/nostr/nip37909'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-37911'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'
import type { EventRecord } from '../storage/types'
import { bindingRecord, trustRecord } from './heap-test-harness'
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

describe('what can change an answer without a statement', () => {
  it('reports a changed identity link, and not the same one again', () => {
    const graph = new Graph()
    expect(graph.setIdentityLink(avatar, '')).toBe(false)
    expect(graph.setIdentityLink(avatar, npub)).toBe(true)
    expect(graph.setIdentityLink(avatar, npub)).toBe(false)
    expect(graph.setIdentityLink(avatar, '')).toBe(true)
  })

  it('reports a new alias, and not the same one again', () => {
    const graph = new Graph()
    expect(graph.bindIdentity(avatar, author)).toBe(true)
    expect(graph.bindIdentity(avatar, author)).toBe(false)
    expect(graph.bindIdentity(avatar, npub)).toBe(true)
  })

  it('knows that a statement with a start or an end date is on the heap', () => {
    const graph = new Graph()
    const subject = { type: 'p' as const, value: npub }
    graph.applyTrustEvent(trustRecord('1', author, subject, 1))
    expect(graph.hasTimedStatements).toBe(false)
    graph.applyTrustEvent(trustRecord('2', author, subject, 1, { createdAt: 2, activeUntil: 9 }))
    expect(graph.hasTimedStatements).toBe(true)
    graph.clear()
    expect(graph.hasTimedStatements).toBe(false)
  })
})

describe('kind 37911 heap bindings', () => {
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
      c: 'rate:information',
      v: '1',
      delegated: true,
    }
    expect(graph.applyTrustEvent(edge)).toBe(true)
    expect(graph.out(author, { kind: AVATAR_TRUST_KIND, context: 'rate:information' })).toHaveLength(1)
    expect(graph.out(author, { context: 'rate:information' })).toHaveLength(0)
  })
})

describe('kind 37911 to list on the bound npub', () => {
  const carol = 'c'.repeat(64)
  const dave = 'd'.repeat(64)
  const avatar2 = 'user:id:22'

  /** `author>avatar` for each binding that names `pubkey`. */
  function incoming(graph: Graph, pubkey: string): string[] {
    const indexes = graph.getNode(pubkey)?.incomingBindings ?? []
    return [...indexes]
      .map((index) => {
        const row = graph.bindingsList[index]!
        return `${row.pubkey}>${row.i}`
      })
      .sort()
  }

  it('indexes a bind on the npub it names', () => {
    const graph = new Graph()
    graph.applyBinding(bindingRecord(author, avatar, npub))

    expect(incoming(graph, npub)).toEqual([`${author}>${avatar}`])
    expect(graph.getNode(author)?.incomingBindings).toBeUndefined()
  })

  it('lists every author that names one npub, including its own bind', () => {
    const graph = new Graph()
    graph.applyBinding(bindingRecord(author, avatar, npub))
    graph.applyBinding(bindingRecord(dave, avatar2, npub))
    graph.applyBinding(bindingRecord(npub, avatar, npub))
    graph.applyBinding(bindingRecord(carol, avatar, dave))

    expect(incoming(graph, npub)).toEqual(
      [`${author}>${avatar}`, `${dave}>${avatar2}`, `${npub}>${avatar}`].sort(),
    )
    expect(incoming(graph, dave)).toEqual([`${carol}>${avatar}`])
  })

  it('moves the entry when a newer bind names another npub', () => {
    const graph = new Graph()
    graph.applyBinding(bindingRecord(author, avatar, npub, { createdAt: 1 }))
    graph.applyBinding(bindingRecord(author, avatar, carol, { createdAt: 2 }))

    expect(graph.getNode(npub)?.incomingBindings).toBeUndefined()
    expect(incoming(graph, carol)).toEqual([`${author}>${avatar}`])
  })

  it('keeps the entry when an older bind arrives late', () => {
    const graph = new Graph()
    graph.applyBinding(bindingRecord(author, avatar, carol, { createdAt: 2 }))
    expect(graph.applyBinding(bindingRecord(author, avatar, npub, { createdAt: 1 }))).toBe(false)

    expect(incoming(graph, carol)).toEqual([`${author}>${avatar}`])
    expect(graph.getNode(npub)).toBeNull()
  })

  it('drops the entry on unbind', () => {
    const graph = new Graph()
    graph.applyBinding(bindingRecord(author, avatar, npub, { createdAt: 1 }))
    graph.applyBinding(bindingRecord(author, avatar, '', { createdAt: 2 }))

    expect(graph.getNode(npub)?.incomingBindings).toBeUndefined()
    expect(graph.getNode(author)?.bindings?.size).toBe(0)
  })

  it('drops the entry when the binding is removed', () => {
    const graph = new Graph()
    const record = bindingRecord(author, avatar, npub)
    graph.applyBinding(record)
    graph.applyBinding(bindingRecord(dave, avatar, npub))

    expect(graph.removeBinding(record)).toBe(true)
    expect(incoming(graph, npub)).toEqual([`${dave}>${avatar}`])
  })

  it('clear empties the to lists', () => {
    const graph = new Graph()
    graph.applyBinding(bindingRecord(author, avatar, npub))
    graph.setIdentityLink(avatar, npub)
    graph.clear()

    expect(graph.getNode(npub)).toBeNull()
    expect(graph.identityAvatars.size).toBe(0)
  })
})

describe('identity link reverse map', () => {
  const carol = 'c'.repeat(64)
  const avatar2 = 'user:id:22'

  function avatarsOf(graph: Graph, pubkey: string): string[] | undefined {
    const avatars = graph.identityAvatars.get(pubkey)
    return avatars ? [...avatars].sort() : undefined
  }

  it('lists every avatar whose identity link names a pubkey', () => {
    const graph = new Graph()
    graph.setIdentityLink(avatar, npub)
    graph.setIdentityLink('USER:ID:22', npub.toUpperCase())

    expect(avatarsOf(graph, npub)).toEqual([avatar, avatar2].sort())
  })

  it('moves an avatar when its link changes, and drops it when the link clears', () => {
    const graph = new Graph()
    graph.setIdentityLink(avatar, npub)
    graph.setIdentityLink(avatar2, npub)

    graph.setIdentityLink(avatar, carol)
    expect(avatarsOf(graph, npub)).toEqual([avatar2])
    expect(avatarsOf(graph, carol)).toEqual([avatar])

    graph.setIdentityLink(avatar2, '')
    expect(avatarsOf(graph, npub)).toBeUndefined()
    expect(graph.identityLinks.has(avatar2)).toBe(false)
  })
})
