import { describe, expect, it } from 'vitest'
import { Graph } from '../graph'
import { DemoEdges } from './demo-edges'

const key = (n: number) => String(n).repeat(64)

function say(graph: Graph, author: number, twitterId: string, v: string, createdAt = 1) {
  const i = `user:id:${twitterId}`
  const record = {
    id: `${author}-${twitterId}-${createdAt}`,
    kind: 37910,
    pubkey: key(author),
    created_at: createdAt,
    addressKey: `37910:${key(author)}:${i}`,
    i,
    p: '',
    c: '',
    s: 'x.com',
    v,
    l: [],
    content: '',
  } as unknown as Parameters<Graph['applyTrustEvent']>[0]
  graph.applyTrustEvent(record)
  return record
}

describe('DemoEdges', () => {
  it('knows who said something about whom, also what is added later', () => {
    const graph = new Graph()
    const edges = new DemoEdges(() => graph)
    say(graph, 1, '100', '1')
    expect([edges.count(), edges.isWoven('100'), edges.isWoven('200')]).toEqual([1, true, false])
    say(graph, 2, '100', '-1')
    say(graph, 2, '200', '1')
    expect(edges.count()).toBe(3)
    expect(edges.pairExists(key(2).toUpperCase(), '200')).toBe(true)
    expect(edges.pairExists(key(1), '200')).toBe(false)
    expect(edges.wovenIds()).toEqual(['100', '200'])
  })

  it('counts a changed answer once, and still knows one that was taken back', () => {
    const graph = new Graph()
    const edges = new DemoEdges(() => graph)
    say(graph, 1, '100', '1')
    edges.count()
    say(graph, 1, '100', '', 2)
    expect(edges.count()).toBe(1)
    // Or the demo would say again what the user has just deleted.
    expect(edges.pairExists(key(1), '100')).toBe(true)
  })

  it('starts over when something is removed or the graph is loaded again', () => {
    const graph = new Graph()
    const edges = new DemoEdges(() => graph)
    const first = say(graph, 1, '100', '1')
    say(graph, 1, '200', '1')
    edges.count()
    graph.removeTrustEvent(first)
    expect([edges.count(), edges.isWoven('100'), edges.isWoven('200')]).toEqual([1, false, true])
    graph.clear()
    expect([edges.count(), edges.isWoven('200')]).toEqual([0, false])
  })
})
