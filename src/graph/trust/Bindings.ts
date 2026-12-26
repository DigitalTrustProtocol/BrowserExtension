/**
 * Kind 32011 slot table for one walk: docs/binding-resolution.md.
 *
 * The walk visits authors and pushes each author's claims onto the avatar the
 * claim names. An avatar never searches. `findSigner` is one map lookup and a
 * tally over that avatar's own rows. `onClaim` tells the resolver which avatar
 * a new claim touched, so a waiting avatar can be bound without a rescan.
 */

import type { BindingFollow } from '../../shared/wot-binding-follow'
import type { Graph } from './Graph'
import type { IBindingEvent } from './types'
import { NO_BINDING_VALUE } from '../../lib/nostr/kind-32011'

/** The author says this avatar has no key. A plain unbind only withdraws. */
export function saysNoBinding(binding: IBindingEvent): boolean {
  return binding.p === '' && binding.v === NO_BINDING_VALUE
}

/**
 * One avatar ↔ npub slot.
 *
 * `degree` is the nearest degree that named this pair. `external` counts the
 * authors recorded at that degree. `self` is the npub's own kind 32011, met at
 * `selfDegree`: one claim like any other, so it votes only at that degree.
 * `votedCount` is this row's votes at the avatar's nearest degree, written by
 * the last tally.
 */
export class Link {
  readonly pIndex: number
  readonly iIndex: number
  degree: number
  external = 0
  self: 0 | 1 = 0
  selfDegree = 0
  votedCount = 0
  /** Every author recorded on this row, in visit order. */
  authorIndexes: number[] = []
  /** Identity-link signer who also has a kind 32011 for this avatar. */
  verified = false
  /** When that signer claimed the avatar. Set with `verified`. */
  verifiedAt = 0

  constructor(pIndex: number, iIndex: number, degree: number) {
    this.pIndex = pIndex
    this.iIndex = iIndex
    this.degree = degree
  }

  /** First author recorded on this row. */
  get authorIndex(): number | undefined {
    return this.authorIndexes[0]
  }

  /** Votes this row casts when `nearest` is the avatar's nearest degree. */
  votes(nearest: number): number {
    if (this.degree !== nearest) return 0
    return this.external + (this.self === 1 && this.selfDegree === nearest ? 1 : 0)
  }

  equals(other: Link): boolean {
    return this.pIndex === other.pIndex && this.iIndex === other.iIndex
  }
}

/** Rows of one avatar. `top` is the strict winner at the nearest degree. */
class AvatarSlots {
  readonly rows = new Map<number, Link>() // pIndex → row
  nearest = 0
  top: Link | undefined
  dirty = false

  row(pIndex: number, iIndex: number, degree: number): Link {
    let link = this.rows.get(pIndex)
    if (!link) {
      link = new Link(pIndex, iIndex, degree)
      this.rows.set(pIndex, link)
      this.dirty = true
    }
    return link
  }

  /** Nearest degree, votes per row, strict winner. A tie leaves `top` unset. */
  tally(): void {
    if (!this.dirty) return
    this.dirty = false
    let nearest = Number.POSITIVE_INFINITY
    for (const row of this.rows.values()) {
      if (row.degree < nearest) nearest = row.degree
    }
    this.nearest = nearest
    let top: Link | undefined
    let highest = 0
    let tie = false
    for (const row of this.rows.values()) {
      const votes = row.votes(nearest)
      row.votedCount = votes
      if (votes > highest) {
        top = row
        highest = votes
        tie = false
      } else if (votes === highest && votes > 0) {
        tie = true
      }
    }
    this.top = tie ? undefined : top
  }
}

export class Bindings {
  readonly graph: Graph
  /** Avatar node index → its rows. */
  readonly slots = new Map<number, AvatarSlots>()
  /** Authors whose kind 32011 claims are already recorded. */
  readonly visitedAuthors = new Set<number>()
  /** Called after a claim is recorded, with the avatar it names. */
  onClaim: ((iIndex: number) => void) | undefined
  /** Identity-link answer per avatar. Null is "no link". Read once per walk. */
  private readonly identity = new Map<number, Link | null>()
  /** The asker's own statement per avatar: a claim, or "no binding". */
  private readonly own = new Map<number, IBindingEvent>()

  constructor(graph: Graph, askerIndex?: number) {
    this.graph = graph
    const asker = askerIndex === undefined ? undefined : graph.nodesList[askerIndex]
    for (const index of asker?.bindings ?? []) {
      const binding = graph.bindingsList[index]
      const iIndex = binding ? graph.nodesIndex.get(binding.i) : undefined
      if (!binding || iIndex === undefined) continue
      const known = this.own.get(iIndex)
      if (!known || binding.created_at >= known.created_at) this.own.set(iIndex, binding)
    }
  }

  /**
   * The asker's own statement decides for this avatar. It always does over
   * the network and a bio alone. Over a verified pair it does only when it is
   * newer than that key's claim, so the asker can overrule, and the account
   * can confirm again later.
   */
  ownDecides(iIndex: number): boolean {
    const own = this.own.get(iIndex)
    if (!own) return false
    const identity = this.identitySigner(iIndex)
    return !identity?.verified || own.created_at > identity.verifiedAt
  }

  /**
   * Record every active kind 32011 of this author at `degree`.
   * False when this author was already recorded: a signer that is both in the
   * layer and bound by an avatar counts once.
   */
  addNode(nodeIndex: number, degree: number): boolean {
    if (this.visitedAuthors.has(nodeIndex)) return false
    this.visitedAuthors.add(nodeIndex)
    const node = this.graph.nodesList[nodeIndex]
    if (!node?.bindings) return true
    for (const bindingIndex of node.bindings) {
      const binding = this.graph.bindingsList[bindingIndex]
      if (binding) this.add(binding, degree, nodeIndex)
    }
    return true
  }

  /**
   * Record one claim: § Recording, plus the self-bind of § Scenario 8.
   * An avatar with no node is skipped, no score can reach it. The bound npub
   * gets a node so the pair can be named even when that key has no edges.
   */
  add(binding: IBindingEvent, degree: number, authorIndex?: number): void {
    if (!binding.p) return // An unbind adds nothing
    const iIndex = this.graph.nodesIndex.get(binding.i)
    if (iIndex === undefined) return
    const author = authorIndex ?? this.graph.nodesIndex.get(binding.pubkey)
    if (author === undefined) return
    const pIndex = this.graph.nodesIndex.get(binding.p) ?? this.graph.addNode(binding.p, 'p').index

    const slots = this.ensureSlots(iIndex)
    const row = slots.row(pIndex, iIndex, degree)
    if (row.authorIndexes.includes(author)) return // The same author is recorded once

    if (author === pIndex) {
      row.self = 1
      row.selfDegree = degree
      if (degree < row.degree) {
        row.degree = degree
        row.external = 0
        row.authorIndexes = []
      }
    } else if (row.degree === degree) {
      row.external += 1
    } else if (row.degree > degree) {
      // A nearer author arrived after a farther one. Only when claims are fed out of walk order.
      row.degree = degree
      row.external = 1
      row.authorIndexes = row.self ? [pIndex] : []
    } else {
      return // Farther external claim. The row stays and adds no vote.
    }
    row.authorIndexes.push(author)
    slots.dirty = true
    this.onClaim?.(iIndex)
  }

  /** The npub to name for this avatar, whatever the evidence. */
  findSigner(iIndex: number): Link | undefined {
    return this.signerFor(iIndex, 'bio')
  }

  /**
   * Strongest evidence first: the asker's own statement when it is newer than a
   * verified pair, the verified pair, the strict winner at the nearest degree,
   * then a key only the bio names. `follow` is the weakest evidence the caller
   * accepts. The asker is degree 0, so the asker's own claim is the nearest
   * there can be. When the asker says there is no binding, nobody is named. A
   * tie names nobody, and a bio does not settle it.
   */
  signerFor(iIndex: number, follow: BindingFollow): Link | undefined {
    const identity = this.identitySigner(iIndex)
    const ownDecides = this.ownDecides(iIndex)
    if (ownDecides && saysNoBinding(this.own.get(iIndex)!)) return undefined
    if (identity?.verified && !ownDecides) return identity
    if (follow === 'confirmed') return undefined
    const slots = this.slots.get(iIndex)
    if (slots && slots.rows.size > 0) {
      slots.tally()
      return follow === 'own' && slots.nearest > 0 ? undefined : slots.top
    }
    return follow === 'bio' ? identity : undefined
  }

  /**
   * Whether `signerFor` can no longer change as this walk goes on. The nearest
   * claims decide, so the first recorded claim settles it.
   */
  settled(iIndex: number, follow: BindingFollow): boolean {
    if (follow === 'confirmed' || follow === 'own') return true
    if (this.identityVerified(iIndex) || this.ownDecides(iIndex)) return true
    return (this.slots.get(iIndex)?.rows.size ?? 0) > 0
  }

  /**
   * Rows that vote for this avatar: the nearest degree plus any self-bind.
   * Empty when the identity-link pair is verified and decides: those claims
   * are ignored.
   */
  claims(iIndex: number): Link[] {
    if (this.identityVerified(iIndex) && !this.ownDecides(iIndex)) return []
    const slots = this.slots.get(iIndex)
    if (!slots) return []
    slots.tally()
    const links: Link[] = []
    for (const row of slots.rows.values()) {
      if (row.votedCount > 0) links.push(row)
    }
    return links
  }

  /** Every row recorded for this avatar, voting or not. */
  recorded(iIndex: number): Link[] {
    const slots = this.slots.get(iIndex)
    if (!slots) return []
    slots.tally()
    return [...slots.rows.values()]
  }

  /** Avatars whose resolution is this npub: § How an npub resolves. */
  recordedAvatars(pIndex: number): Link[] {
    const links: Link[] = []
    for (const iIndex of this.slots.keys()) {
      const link = this.findSigner(iIndex)
      if (link && link.pIndex === pIndex) links.push(link)
    }
    return links
  }

  /** Identity link is set, and that signer has an active kind 32011 for this avatar. */
  identityVerified(iIndex: number): boolean {
    return this.identitySigner(iIndex)?.verified ?? false
  }

  identitySigner(iIndex: number): Link | undefined {
    const cached = this.identity.get(iIndex)
    if (cached !== undefined) return cached ?? undefined
    const pubkey = this.graph.identityLinkFor(iIndex)
    if (!pubkey) {
      this.identity.set(iIndex, null)
      return undefined
    }
    const pNode = this.graph.addNode(pubkey, 'p')
    const link = new Link(pNode.index, iIndex, 0)
    const subject = this.avatarSubject(iIndex)
    const claim = subject === undefined ? undefined : this.graph.bindingBy(pubkey, subject)
    link.verified = claim?.p.toLowerCase() === pubkey.toLowerCase()
    if (link.verified) {
      link.verifiedAt = claim!.created_at
      link.self = 1
      link.votedCount = 1
      link.authorIndexes.push(pNode.index)
    }
    this.identity.set(iIndex, link)
    return link
  }

  avatarSubject(iIndex: number): string | undefined {
    const node = this.graph.nodesList[iIndex]
    if (!node) return undefined
    if (this.graph.identityLinks.has(node.id)) return node.id
    for (const subject of this.graph.identityLinks.keys()) {
      if (this.graph.nodesIndex.get(subject) === iIndex) return subject
    }
    return node.type === 'i' ? node.id : undefined
  }

  private ensureSlots(iIndex: number): AvatarSlots {
    let slots = this.slots.get(iIndex)
    if (!slots) {
      slots = new AvatarSlots()
      this.slots.set(iIndex, slots)
    }
    return slots
  }
}
