import { describe, expect, it } from 'vitest'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import { Bindings } from './trust/Bindings'
import { Graph } from './trust/Graph'
import type { IBindingEvent } from './trust/types'

function hex(n: number): string {
  return n.toString(16).padStart(64, '0')
}

function avatar(n: number): string {
  return `user:id:${n}`
}

function claim(
  graph: Graph,
  bindings: Bindings,
  author: number,
  avatarId: string,
  npub: string,
  degree: number,
): void {
  graph.addNode(avatarId, 'i')
  graph.addNode(npub, 'p')
  const pubkey = hex(author)
  const event: IBindingEvent = {
    id: author.toString(16).padStart(64, 'a'),
    pubkey,
    created_at: author,
    kind: BINDING_STATEMENT_KIND,
    addressKey: `${BINDING_STATEMENT_KIND}:${pubkey}:${avatarId}:${npub}`,
    i: avatarId,
    s: 'x.com',
    p: npub,
  }
  expect(graph.applyBinding(event)).toBe(true)
  bindings.addNode(graph.getNode(pubkey)!.index, degree)
}

function claims(
  graph: Graph,
  bindings: Bindings,
  count: number,
  avatarId: string,
  npub: string,
  degree: number,
  start: number,
): number {
  for (let n = 0; n < count; n++) {
    claim(graph, bindings, start + n, avatarId, npub, degree)
  }
  return start + count
}

describe('Bindings2 avatar to npub', () => {
  it('keeps the highest count as top for the avatar and the npub', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const i1 = avatar(1)
    const i2 = avatar(2)
    const p1 = hex(1)
    const p2 = hex(2)
    let author = 100
    author = claims(graph, bindings, 2, i1, p2, 1, author)
    author = claims(graph, bindings, 2, i2, p1, 1, author)
    author = claims(graph, bindings, 4, i1, p1, 1, author)
    claims(graph, bindings, 1, i2, p2, 1, author)

    const i1Index = graph.getNode(i1)!.index
    const i2Index = graph.getNode(i2)!.index
    const p1Index = graph.getNode(p1)!.index

    expect(bindings.findSigner(i1Index)?.pIndex).toBe(p1Index)
    expect(bindings.findSigner(i2Index)?.pIndex).toBe(p1Index)

    const i1Links = bindings.degreeMap[1]!.i.get(i1Index)!
    expect(i1Links.top?.pIndex).toBe(p1Index)
    expect(i1Links.top?.votedCount).toBe(4)

    const p1Links = bindings.degreeMap[1]!.p.get(p1Index)!
    expect(p1Links.top?.iIndex).toBe(i1Index)
    expect(p1Links.top?.votedCount).toBe(4)
  })

  it('resolves the asker at degree 0', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const npub = hex(1)
    claim(graph, bindings, 1, avatarId, npub, 0)

    expect(bindings.findSigner(graph.getNode(avatarId)!.index)?.pIndex).toBe(graph.getNode(npub)!.index)
  })

  it('records every binding on one author', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const author = hex(50)
    const first = avatar(1)
    const second = avatar(2)
    const npub = hex(1)
    graph.addNode(first, 'i')
    graph.addNode(second, 'i')
    graph.addNode(npub, 'p')
    for (const [avatarId, at] of [
      [first, 1],
      [second, 2],
    ] as const) {
      const event: IBindingEvent = {
        id: at.toString(16).padStart(64, 'b'),
        pubkey: author,
        created_at: at,
        kind: BINDING_STATEMENT_KIND,
        addressKey: `${BINDING_STATEMENT_KIND}:${author}:${avatarId}`,
        i: avatarId,
        s: 'x.com',
        p: npub,
      }
      expect(graph.applyBinding(event)).toBe(true)
    }
    bindings.addNode(graph.getNode(author)!.index, 0)

    expect(bindings.findSigner(graph.getNode(first)!.index)?.pIndex).toBe(graph.getNode(npub)!.index)
    expect(bindings.findSigner(graph.getNode(second)!.index)?.pIndex).toBe(graph.getNode(npub)!.index)
  })

  it('keeps a degree 0 avatar when a later degree names another npub', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const near = avatar(1)
    const far = avatar(2)
    const nearPubkey = hex(1)
    const farPubkey = hex(2)
    let author = 300
    author = claims(graph, bindings, 1, near, nearPubkey, 0, author)
    claims(graph, bindings, 8, near, farPubkey, 2, author)
    claims(graph, bindings, 8, far, nearPubkey, 2, author)

    expect(bindings.findSigner(graph.getNode(near)!.index)?.pIndex).toBe(graph.getNode(nearPubkey)!.index)
    expect(bindings.findSigner(graph.getNode(far)!.index)?.pIndex).toBe(graph.getNode(nearPubkey)!.index)
  })

  it('names no signer when two npubs tie at the nearest degree', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const left = hex(1)
    const right = hex(2)
    let author = 400
    author = claims(graph, bindings, 2, avatarId, left, 1, author)
    author = claims(graph, bindings, 2, avatarId, right, 1, author)
    claims(graph, bindings, 5, avatarId, left, 3, author)

    const avatarIndex = graph.getNode(avatarId)!.index
    const links = bindings.degreeMap[1]!.i.get(avatarIndex)!
    expect(links.get(graph.getNode(left)!.index)?.votedCount).toBe(2)
    expect(links.get(graph.getNode(right)!.index)?.votedCount).toBe(2)
    expect(links.top).toBeUndefined()
    expect(bindings.findSigner(avatarIndex)).toBeUndefined()
    expect(bindings.claims(avatarIndex)).toHaveLength(2)
  })
})

describe('identity link', () => {
  it('keeps the identity-link signer when another signer has more claims', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const linked = hex(9)
    const other = hex(2)
    graph.setIdentityLink(avatarId, linked)
    claims(graph, bindings, 5, avatarId, other, 1, 10)

    const avatarIndex = graph.getNode(avatarId)!.index
    const winner = bindings.findSigner(avatarIndex)
    expect(winner?.pIndex).toBe(graph.getNode(linked)!.index)
    expect(winner?.verified).toBe(false)
    expect(graph.identityLinkFor(avatarIndex)).toBe(linked)
    expect(graph.iToP.has(avatarId)).toBe(false)
    expect(graph.getNode(avatarId)?.type).toBe('i')
    expect(bindings.claims(avatarIndex).map((link) => link.pIndex)).toEqual([
      graph.getNode(other)!.index,
    ])
  })

  it('names the signer with a strictly higher count at the nearest degree', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const near = hex(1)
    const far = hex(2)
    let author = 500
    author = claims(graph, bindings, 2, avatarId, near, 1, author)
    author = claims(graph, bindings, 1, avatarId, far, 1, author)
    claims(graph, bindings, 9, avatarId, far, 3, author)

    const avatarIndex = graph.getNode(avatarId)!.index
    expect(graph.identityLinkFor(avatarIndex)).toBe('')
    expect(bindings.findSigner(avatarIndex)?.pIndex).toBe(graph.getNode(near)!.index)
    expect(bindings.findSigner(avatarIndex)?.verified).toBe(false)
    expect(bindings.degreeMap[1]!.i.get(avatarIndex)!.get(graph.getNode(far)!.index)?.votedCount).toBe(1)
  })

  it('verifies the identity-link signer and ignores other claims', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const linked = hex(9)
    const other = hex(2)
    graph.setIdentityLink(avatarId, linked)
    graph.addNode(avatarId, 'i')
    graph.addNode(linked, 'p')
    const event: IBindingEvent = {
      id: 'c'.repeat(64),
      pubkey: linked,
      created_at: 1,
      kind: BINDING_STATEMENT_KIND,
      addressKey: `${BINDING_STATEMENT_KIND}:${linked}:${avatarId}`,
      i: avatarId,
      s: 'x.com',
      p: linked,
    }
    expect(graph.applyBinding(event)).toBe(true)
    claims(graph, bindings, 4, avatarId, other, 1, 20)

    const avatarIndex = graph.getNode(avatarId)!.index
    expect(bindings.degreeMap[1]!.i.get(avatarIndex)?.size).toBe(1)
    const winner = bindings.findSigner(avatarIndex)
    expect(winner?.pIndex).toBe(graph.getNode(linked)!.index)
    expect(winner?.verified).toBe(true)
    expect(bindings.identityVerified(avatarIndex)).toBe(true)
    expect(bindings.claims(avatarIndex)).toEqual([])
  })

  it('clears the identity link and falls back to the tally', () => {
    const graph = new Graph()
    const bindings = new Bindings(graph)
    const avatarId = avatar(1)
    const linked = hex(9)
    const other = hex(2)
    graph.setIdentityLink(avatarId, linked)
    graph.setIdentityLink(avatarId, '')
    claims(graph, bindings, 1, avatarId, other, 1, 1)

    const avatarIndex = graph.getNode(avatarId)!.index
    expect(graph.identityLinkFor(avatarIndex)).toBe('')
    expect(graph.identityLinks.has(avatarId)).toBe(false)
    expect(bindings.findSigner(avatarIndex)?.pIndex).toBe(graph.getNode(other)!.index)
    expect(bindings.findSigner(avatarIndex)?.verified).toBe(false)
  })
})
