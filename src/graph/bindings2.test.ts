import { describe, expect, it } from 'vitest'
import { BINDING_STATEMENT_KIND } from '../lib/nostr/kind-32011'
import { BindingGraph } from './trust/Bindings2'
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
  bindings: BindingGraph,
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
    subject: avatarId,
    subjectType: 'i',
    scope: 'x.com',
    boundPubkey: npub,
  }
  expect(graph.applyBinding(event)).toBe(true)
  bindings.addNode(graph.getNode(pubkey)!.index, degree)
}

function claims(
  graph: Graph,
  bindings: BindingGraph,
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
  it('sorts the avatar list and the npub list independently', () => {
    const graph = new Graph()
    const bindings = new BindingGraph(graph)
    const i1 = avatar(1)
    const i2 = avatar(2)
    const p1 = hex(1)
    const p2 = hex(2)
    let author = 100
    // Lower pair is recorded first, then the higher count has to move to slot 0.
    author = claims(graph, bindings, 2, i1, p2, 1, author)
    author = claims(graph, bindings, 2, i2, p1, 1, author)
    author = claims(graph, bindings, 4, i1, p1, 1, author)
    claims(graph, bindings, 1, i2, p2, 1, author)

    const i1Index = graph.getNode(i1)!.index
    const i2Index = graph.getNode(i2)!.index
    const p1Index = graph.getNode(p1)!.index
    const p2Index = graph.getNode(p2)!.index

    expect(bindings.find(i1Index)?.pIndex).toBe(p1Index)
    expect(bindings.find(i2Index)?.pIndex).toBe(p1Index)

    const i1Links = bindings.degreeMap[1]!.i.get(i1Index)!
    expect(i1Links.top?.pIndex).toBe(p1Index)
    expect(i1Links.list.map((link) => link.votedCount)).toEqual([4, 2])
    expect(i1Links.list.map((link) => link.pIndex)).toEqual([p1Index, p2Index])

    const p1Links = bindings.degreeMap[1]!.p.get(p1Index)!
    expect(p1Links.top?.iIndex).toBe(i1Index)
    expect(p1Links.list.map((link) => link.votedCount)).toEqual([4, 2])
    expect(p1Links.list.map((link) => link.iIndex)).toEqual([i1Index, i2Index])
  })

  it('resolves the asker at degree 0', () => {
    const graph = new Graph()
    const bindings = new BindingGraph(graph)
    const avatarId = avatar(1)
    const npub = hex(1)
    claim(graph, bindings, 1, avatarId, npub, 0)

    expect(bindings.find(graph.getNode(avatarId)!.index)?.pIndex).toBe(graph.getNode(npub)!.index)
  })

  it('records every binding on one author', () => {
    const graph = new Graph()
    const bindings = new BindingGraph(graph)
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
        subject: avatarId,
        subjectType: 'i',
        scope: 'x.com',
        boundPubkey: npub,
      }
      expect(graph.applyBinding(event)).toBe(true)
    }
    bindings.addNode(graph.getNode(author)!.index, 0)

    expect(bindings.find(graph.getNode(first)!.index)?.pIndex).toBe(graph.getNode(npub)!.index)
    expect(bindings.find(graph.getNode(second)!.index)?.pIndex).toBe(graph.getNode(npub)!.index)
  })

  it('keeps a degree 0 avatar when a later degree names another npub', () => {
    const graph = new Graph()
    const bindings = new BindingGraph(graph)
    const near = avatar(1)
    const far = avatar(2)
    const nearPubkey = hex(1)
    const farPubkey = hex(2)
    let author = 300
    author = claims(graph, bindings, 1, near, nearPubkey, 0, author)
    claims(graph, bindings, 8, near, farPubkey, 2, author)
    claims(graph, bindings, 8, far, nearPubkey, 2, author)

    expect(bindings.find(graph.getNode(near)!.index)?.pIndex).toBe(graph.getNode(nearPubkey)!.index)
    expect(bindings.find(graph.getNode(far)!.index)?.pIndex).toBe(graph.getNode(nearPubkey)!.index)
  })

  it('returns the first equal link when two npubs tie', () => {
    const graph = new Graph()
    const bindings = new BindingGraph(graph)
    const avatarId = avatar(1)
    const left = hex(1)
    const right = hex(2)
    let author = 400
    author = claims(graph, bindings, 2, avatarId, left, 1, author)
    claims(graph, bindings, 2, avatarId, right, 1, author)

    const avatarIndex = graph.getNode(avatarId)!.index
    const links = bindings.degreeMap[1]!.i.get(avatarIndex)!
    expect(links.list.map((link) => link.votedCount)).toEqual([2, 2])
    expect(bindings.find(avatarIndex)?.pIndex).toBe(graph.getNode(left)!.index)
  })
})
