/**
 * The X accounts people in a network walk trust, as keys. The key of an account
 * is the one the trust walk goes to: docs/binding-resolution.md. Only those met
 * so far are heard, so the nearest claims decide here too.
 */

import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'
import { TRUST_STATEMENT_KIND } from '../lib/nostr/kind-37909'
import type { BindingFollow } from '../shared/wot-binding-follow'
import { Bindings } from './trust/Bindings'
import {
  currentStatement,
  isValidAt,
  trustEdgeValue,
  type IEdge,
} from './trust/Edge'
import type { Graph } from './trust/Graph'

export class NetworkAccounts {
  readonly #graph: Graph
  readonly #follow: BindingFollow
  readonly #context: string
  readonly #now: number
  /** One view per root: what a root says about a key counts only for that root. */
  readonly #views: Bindings[]
  /** Accounts trusted by somebody in the network. */
  readonly #trusted = new Set<number>()
  /** Those whose key is not known yet, or only from the bio, with the authors who trust them. */
  readonly #waiting = new Map<number, Set<string>>()
  readonly #touched = new Set<number>()

  constructor(
    graph: Graph,
    roots: readonly string[],
    options: { follow: BindingFollow; context: string; now: number },
  ) {
    this.#graph = graph
    this.#follow = options.follow
    this.#context = options.context
    this.#now = options.now
    this.#views = roots.map((root) => {
      const view = new Bindings(graph, graph.getNode(root)?.index)
      view.onClaim = (iIndex) => {
        if (this.#waiting.has(iIndex)) this.#touched.add(iIndex)
      }
      return view
    })
  }

  /** From here on, what this author says about keys counts. */
  meet(author: string, depth: number): void {
    const index = this.#graph.getNode(author)?.index
    if (index === undefined) return
    for (const view of this.#views) view.addNode(index, depth)
  }

  /** Keys of the accounts this author trusts. An account without one waits. */
  *trustedBy(author: string): Iterable<string> {
    for (const [index, edge] of this.#statements(author, AVATAR_TRUST_KIND)) {
      if (trustEdgeValue(edge) !== 1) continue
      const node = this.#graph.nodesList[index]
      if (node?.type === 'p') {
        yield node.id // An account the user has linked to a key of their own
        continue
      }
      this.#trusted.add(index)
      const keys = this.keysOf(index)
      // A key that only the bio names gives way to what people farther out say.
      const settled = this.#views.every((view) => view.settled(index, this.#follow))
      if (keys.size === 0 || !settled) {
        const waiting = this.#waiting.get(index)
        if (waiting) waiting.add(author)
        else this.#waiting.set(index, new Set([author]))
      }
      for (const key of keys) {
        if (this.#stillTrusts(author, edge, key)) yield key
      }
    }
  }

  /** Keys of waiting accounts that a claim has named since the last call. */
  woken(): string[] {
    const keys = new Set<string>()
    for (const index of this.#touched) {
      const waiting = this.#waiting.get(index)
      const found = this.keysOf(index)
      if (!waiting || found.size === 0) continue
      this.#waiting.delete(index)
      for (const author of waiting) {
        const edge = this.#statement(author, AVATAR_TRUST_KIND, index)
        for (const key of found) {
          if (edge && this.#stillTrusts(author, edge, key)) keys.add(key)
        }
      }
    }
    this.#touched.clear()
    return [...keys].sort()
  }

  /** The key the walk goes to for this account, for each root. Usually one. */
  keysOf(iIndex: number): Set<string> {
    const keys = new Set<string>()
    const id = this.#graph.nodesList[iIndex]?.id
    if (
      id === undefined ||
      (!this.#graph.identityLinks.has(id) && !this.#graph.avatarBindings.has(id))
    ) {
      return keys // Nobody has named one, as for most accounts
    }
    for (const view of this.#views) {
      const link = view.signerFor(iIndex, this.#follow)
      const key = link && this.#graph.nodesList[link.pIndex]?.id.toLowerCase()
      if (key) keys.add(key)
    }
    return keys
  }

  /** Keys behind the accounts this root distrusts, unless it trusts the key since. */
  *distrustedBy(root: string): Iterable<string> {
    for (const [index, edge] of this.#statements(root, AVATAR_TRUST_KIND)) {
      if (trustEdgeValue(edge) !== -1) continue
      for (const key of this.keysOf(index)) {
        const current = currentStatement(edge, this.#aboutKey(root, key))
        if (current && trustEdgeValue(current) === -1) yield key
      }
    }
  }

  /** Keys that the bio of a trusted account names, and that have not claimed it. */
  unconfirmed(): string[] {
    const keys = new Set<string>()
    for (const index of this.#trusted) {
      const id = this.#graph.nodesList[index]?.id
      const key = id && this.#graph.identityLinks.get(id)
      if (key && !this.#graph.authorBindsAvatar(key, id)) keys.add(key.toLowerCase())
    }
    return [...keys]
  }

  /**
   * An account and its key are one person, and each author has one vote about
   * them. Trust in the account never reopens a key the same author distrusts.
   */
  #stillTrusts(author: string, account: IEdge, key: string): boolean {
    const about = this.#aboutKey(author, key)
    if (about && trustEdgeValue(about) === -1) return false
    const current = currentStatement(account, about)
    return current !== undefined && trustEdgeValue(current) === 1
  }

  #aboutKey(author: string, key: string): IEdge | undefined {
    const index = this.#graph.getNode(key)?.index
    return index === undefined
      ? undefined
      : this.#statement(author, TRUST_STATEMENT_KIND, index)
  }

  #statement(author: string, kind: number, peer: number): IEdge | undefined {
    const node = this.#graph.getNode(author)
    if (!node) return undefined
    for (const context of this.#graph.getContextIndexes(this.#context, kind)) {
      for (const index of node.outbound.get(context)?.get(peer) ?? []) {
        const edge = this.#graph.edgesList[index]
        if (edge && isValidAt(edge, this.#now)) return edge
      }
    }
    return undefined
  }

  /** The most specific statement in force of this author about each subject. */
  *#statements(author: string, kind: number): Iterable<[number, IEdge]> {
    const node = this.#graph.getNode(author)
    if (!node) return
    const heard = new Set<number>()
    const contexts = this.#graph.getContextIndexes(this.#context, kind)
    for (const [peer, index] of node.getOut(contexts)) {
      const edge = this.#graph.edgesList[index]
      if (!edge || heard.has(peer) || !isValidAt(edge, this.#now)) continue
      heard.add(peer)
      yield [peer, edge]
    }
  }
}
