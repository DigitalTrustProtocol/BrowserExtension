/**
 * Who said something about whom in the demo network, to look up directly. The growth
 * asks this several times for each account, and a user can have seen many thousands.
 *
 * The graph only appends, and a newer statement keeps its slot, so only what was added
 * since the last question is read. A removal starts it over.
 *
 * @module background/demo-edges
 */

import type { Graph } from '../graph'
import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-37909'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'

const USER_SUBJECT = /^user:id:(\d+)$/

type DemoGraph = Pick<Graph, 'edgesList' | 'eventRemovedSinceLastSave'>

export class DemoEdges {
  readonly #graph: () => DemoGraph
  #list: DemoGraph['edgesList'] | undefined
  #removed = 0
  #read = 0
  #count = 0
  /** X account → keys with a statement about it, a Delete included. */
  readonly #authors = new Map<string, Set<string>>()

  constructor(graph: () => DemoGraph) {
    this.#graph = graph
  }

  #update(): void {
    const { edgesList, eventRemovedSinceLastSave } = this.#graph()
    if (edgesList !== this.#list || eventRemovedSinceLastSave !== this.#removed) {
      this.#list = edgesList
      this.#removed = eventRemovedSinceLastSave
      this.#read = 0
      this.#count = 0
      this.#authors.clear()
    }
    for (; this.#read < edgesList.length; this.#read += 1) {
      const edge = edgesList[this.#read]
      if (!edge) continue
      if (edge.kind !== TRUST_STATEMENT_KIND && edge.kind !== AVATAR_TRUST_KIND) continue
      this.#count += 1
      if (edge.kind !== AVATAR_TRUST_KIND) continue
      const twitterId = USER_SUBJECT.exec(edge.i)?.[1]
      if (!twitterId) continue
      const authors = this.#authors.get(twitterId)
      const author = edge.pubkey.toLowerCase()
      if (authors) authors.add(author)
      else this.#authors.set(twitterId, new Set([author]))
    }
  }

  /** Statements about people. Ratings are not in it. */
  count(): number {
    this.#update()
    return this.#count
  }

  isWoven(twitterId: string): boolean {
    this.#update()
    return this.#authors.has(twitterId)
  }

  pairExists(authorPubkey: string, twitterId: string): boolean {
    this.#update()
    return this.#authors.get(twitterId)?.has(authorPubkey.trim().toLowerCase()) === true
  }

  wovenIds(): string[] {
    this.#update()
    return [...this.#authors.keys()]
  }
}
