/**
 * Vendored from DigitalTrustProtocol/Trust (src/lib/trust/graph/Graph.ts).
 * Attention: edges are 
Events rows read by column; i↔p identity map converts i-nodes in place.
 */

import {
  edgeSubject,
  isActiveStatement,
  isValidAt,
  ratingEdgeScore,
  trustEdgeValue,
  type IEdge,
} from './Edge'
import { eachPeerEdge, removePeerEdge, Node } from './Node'
import type { IBindingEvent, ITrustEvent, SubjectType } from './types'
import { saysNoBinding } from './Bindings'
import { TRUST_STATEMENT_KIND } from '../../lib/nostr/kind-37909'
import { AVATAR_TRUST_KIND } from '../../lib/nostr/kind-37910'
import { BINDING_STATEMENT_KIND } from '../../lib/nostr/kind-37911'
import { RATING_STATEMENT_KIND } from '../../lib/nostr/kind-37914'
import { ScoreKind } from './IResolveStrategy'

export type { GraphTrustValue } from './types'

export interface GraphTrustEdgePayload {
  /** `events.addressKey` (`kind:pubkey:d`). Heap `edgesIndex` key. */
  addressKey: string
  dTag: string
  author: string
  kind: number
  value: -1 | 0 | 1
  /** Kind 37914 numeric score. Trust polarity stays in `value`. */
  score?: number
  context: string
  createdAt: number
  eventId?: string
  activate?: number
  expire?: number
  content?: string
}

export interface GraphTrustConnectionPayload {
  author: string
  subject: string
  subjectType: SubjectType
  edge: GraphTrustEdgePayload
}

export interface GraphTrustConnectionOptions {
  context?: string
  value?: -1 | 0 | 1
  /** Edge kind filter. Default 37909. Context buckets are keyed by kind. */
  kind?: number
  /** Peer-node type filter. Not a context-bucket key. */
  subjectType?: SubjectType
  includeInactive?: boolean
  now?: number
}

export interface IGraph {
  applyTrustEvent(trust: ITrustEvent): boolean
  applyBinding(binding: IBindingEvent): boolean
  removeTrustEvent(trust: ITrustEvent): boolean
  removeBinding(binding: IBindingEvent): boolean
  getContextIndexes(context: string, kind: number): number[]
  getAllContextIndexes(context: string, kinds: number[]): number[]
  out(
    authorId: string,
    options?: GraphTrustConnectionOptions,
  ): GraphTrustConnectionPayload[]
  in(
    subjectId: string,
    options?: GraphTrustConnectionOptions,
  ): GraphTrustConnectionPayload[]
  addNode(id: string, type: SubjectType): Node
  getNode(id: string): Node | null
  createNode(id: string, type: SubjectType): Node
  readonly nodesIndex: Map<string, number>
  readonly nodesList: Array<Node | null>
  readonly edgesList: Array<IEdge | null>
  readonly bindingsIndex: Map<string, number>
  readonly bindingsList: Array<IBindingEvent | null>
  //readonly verifiedBindings: Map<number, string> // Map of binding indexes to pubkeys
}

/** Context bucket keys: kind, then optional `c` segments (`37909:identity`). */
function contextIndexKeys(kind: number, context: string): string[] {
  const bucket = String(kind)
  if (context.length === 0) return [bucket]
  const keys: string[] = []
  let key = ''
  for (const segment of [bucket, ...context.split(':')]) {
    key = key.length > 0 ? `${key}:${segment}` : segment
    keys.push(key)
  }
  return keys.reverse()
}

function contextKey(kind: number, context: string): string {
  return contextIndexKeys(kind, context)[0]!
}

function shouldReplaceEdge(
  existing: { id: string; created_at: number },
  incoming: { id: string; created_at: number },
): 'keep' | 'replace' | 'ignore' {
  if (existing.created_at > incoming.created_at) return 'ignore'
  if (existing.created_at < incoming.created_at) return 'replace'
  if (incoming.id.localeCompare(existing.id) < 0) return 'replace'
  if (incoming.id === existing.id) return 'replace'
  return 'ignore'
}

export class Graph implements IGraph {
  nodesIndex: Map<string, number> = new Map()
  nodesList: Array<Node | null> = []

  contextIndex: Map<string, number> = new Map()
  contextList: Array<string | null> = []

  edgesIndex: Map<string, number> = new Map()
  edgesList: Array<IEdge | null> = []
  bindingsIndex: Map<string, number> = new Map()
  bindingsList: Array<IBindingEvent | null> = []
  /** Avatar subject → kind 37911 slots that speak about it, whoever wrote them. */
  avatarBindings: Map<string, Set<number>> = new Map()

  /** Canonical i-subject (`user:id:<digits>`) → pubkey. */
  iToP: Map<string, string> = new Map()
  /** Pubkey → i-subjects. 1 Nostr → N X. */
  pToI: Map<string, Set<string>> = new Map()
  /**
   * Avatar subject (`user:id:<digits>`) → identity-link pubkey.
   * Data for the walk. Empty clears. Not an i↔p alias.
   */
  identityLinks: Map<string, string> = new Map()
  /** Pubkey → avatar subjects whose identity link names it. Reverse of `identityLinks`. */
  identityAvatars: Map<string, Set<string>> = new Map()

  /**
   * True once a statement with a start or an end date is on the heap. Answers
   * can then change with time alone. It stays true until `clear`.
   */
  hasTimedStatements = false

  eventAddedSinceLastSave = 0
  eventRemovedSinceLastSave = 0

  clear(): void {
    this.nodesIndex.clear()
    this.nodesList = []
    this.contextIndex.clear()
    this.contextList = []
    this.edgesIndex.clear()
    this.edgesList = []
    this.bindingsIndex.clear()
    this.bindingsList = []
    this.avatarBindings.clear()
    this.iToP.clear()
    this.pToI.clear()
    this.identityLinks.clear()
    this.identityAvatars.clear()
    this.hasTimedStatements = false
    this.eventAddedSinceLastSave = 0
    this.eventRemovedSinceLastSave = 0
  }

  /** Alias an avatar onto a key. False when it already was. */
  bindIdentity(iSubject: string, pubkey: string): boolean {
    const iKey = iSubject.toLowerCase()
    const pKey = pubkey.toLowerCase()
    const previous = this.iToP.get(iKey)
    this.iToP.set(iKey, pKey)
    let aliases = this.pToI.get(pKey)
    if (!aliases) {
      aliases = new Set()
      this.pToI.set(pKey, aliases)
    }
    aliases.add(iKey)

    if (previous && previous !== pKey) {
      const oldAliases = this.pToI.get(previous)
      if (oldAliases) {
        oldAliases.delete(iKey)
        if (oldAliases.size === 0) this.pToI.delete(previous)
      }
      this.rebindSubjectEdges(iKey, previous)
    }

    const iIndex = this.nodesIndex.get(iKey)
    const iNode = iIndex !== undefined ? this.nodesList[iIndex] : null
    const pIndex = this.nodesIndex.get(pKey)
    const pNode = pIndex !== undefined ? this.nodesList[pIndex] : null

    if (iNode && iNode.type === 'i' && iNode.id === iKey && !pNode) {
      this.convertIToP(iNode, pKey)
      return previous !== pKey
    }
    if (
      iNode &&
      iNode.type === 'i' &&
      iNode.id === iKey &&
      pNode &&
      iNode !== pNode
    ) {
      this.absorbINodeIntoP(iNode, pNode)
      return previous !== pKey
    }
    if (pNode) {
      this.nodesIndex.set(iKey, pNode.index)
    }
    return previous !== pKey
  }

  /**
   * Stream one avatar's identity-link pubkey. Empty string clears it.
   * False when nothing changed.
   */
  setIdentityLink(avatarSubject: string, pubkey: string): boolean {
    const key = avatarSubject.toLowerCase()
    const hex = pubkey.trim().toLowerCase()
    const previous = this.identityLinks.get(key)
    if ((previous ?? '') === hex) return false
    if (previous) this.dropIdentityAvatar(previous, key)
    if (hex.length === 0) {
      this.identityLinks.delete(key)
      return true
    }
    this.identityLinks.set(key, hex)
    let avatars = this.identityAvatars.get(hex)
    if (!avatars) {
      avatars = new Set()
      this.identityAvatars.set(hex, avatars)
    }
    avatars.add(key)
    return true
  }

  private dropIdentityAvatar(pubkey: string, avatar: string): void {
    const avatars = this.identityAvatars.get(pubkey)
    if (!avatars) return
    avatars.delete(avatar)
    if (avatars.size === 0) this.identityAvatars.delete(pubkey)
  }

  /** Identity-link pubkey for this avatar node, or empty when unset. */
  identityLinkFor(nodeIndex: number): string {
    const node = this.nodesList[nodeIndex]
    if (!node) return ''
    const direct = this.identityLinks.get(node.id)
    if (direct) return direct
    for (const [subject, hex] of this.identityLinks) {
      if (this.nodesIndex.get(subject) === nodeIndex) return hex
    }
    return ''
  }

  /**
   * Active kind 37911 whose author is `authorPubkey` and whose avatar is
   * `avatarSubject`. An empty `p` is an unbind and is not a bind.
   */
  authorBindsAvatar(authorPubkey: string, avatarSubject: string): boolean {
    const own = this.bindingBy(authorPubkey, avatarSubject)
    return own?.p.toLowerCase() === authorPubkey.toLowerCase()
  }

  /**
   * What this author says about the avatar's key now: a claim, or "no key"
   * (`saysNoBinding`). Undefined when they said nothing or withdrew it.
   */
  bindingBy(authorPubkey: string, avatarSubject: string): IBindingEvent | undefined {
    const author = this.getNode(authorPubkey)
    if (!author?.bindings) return undefined
    const avatar = avatarSubject.toLowerCase()
    let newest: IBindingEvent | undefined
    for (const index of author.bindings) {
      const binding = this.bindingsList[index]
      if (!binding || binding.i.toLowerCase() !== avatar) continue
      if (!newest || binding.created_at >= newest.created_at) newest = binding
    }
    return newest
  }

  /** Every key an active kind 37911 names for this avatar. Whose word counts is for the walk to decide. */
  claimedKeys(avatarSubject: string): Set<string> {
    const keys = new Set<string>()
    for (const index of this.avatarBindings.get(avatarSubject.toLowerCase()) ?? []) {
      const key = this.bindingsList[index]?.p
      if (key) keys.add(key.toLowerCase())
    }
    return keys
  }

  applyTrustEvent(trust: ITrustEvent): boolean {
    if (
      trust.kind !== TRUST_STATEMENT_KIND &&
      trust.kind !== AVATAR_TRUST_KIND &&
      trust.kind !== RATING_STATEMENT_KIND
    ) {
      return false
    }
    const subject = edgeSubject(trust)
    if (!subject || !trust.addressKey) {
      return false
    }

    const authorNode = this.addNode(trust.pubkey, 'p')
    const subjectNode = this.addNode(subject.id, subject.type)
    if (!this.preferSpecificScope(authorNode, subjectNode.index, trust)) {
      return false
    }

    const contextIndex = this.applyContext(trust.c, trust.kind)

    const edgeIndex = this.addEdge(trust)
    if (edgeIndex === null) return false

    if (isActiveStatement(trust)) {
      authorNode.addOut(contextIndex, subjectNode.index, edgeIndex)
      subjectNode.addIn(contextIndex, authorNode.index, edgeIndex)
      if (trust.x !== undefined || trust.y !== undefined) this.hasTimedStatements = true
    } else {
      this.unlinkEdge(edgeIndex) // This slot only: two X accounts of the user share one node
    }

    this.eventAddedSinceLastSave++
    return true
  }

  removeTrustEvent(trust: ITrustEvent): boolean {
    if (!trust.addressKey) return false
    const key = trust.addressKey
    const edgeIndex = this.edgesIndex.get(key)
    if (edgeIndex === undefined) return false
    this.unlinkEdge(edgeIndex)
    this.edgesList[edgeIndex] = null
    this.edgesIndex.delete(key)
    this.eventRemovedSinceLastSave++
    return true
  }

  /**
   * Kind 37911. The author `p` node indexes the slot (from list), and the
   * bound `p` node indexes it too (to list). A newer bind for another npub
   * moves the to-list entry. An empty bound `p` keeps the tombstone and drops
   * both indexes. "No binding" has an empty `p` too, but it is a statement, so
   * the author keeps it. Does not alias the avatar onto a pubkey.
   */
  applyBinding(binding: IBindingEvent): boolean {
    if (binding.kind !== BINDING_STATEMENT_KIND) return false
    if (!binding.i || !binding.addressKey) {
      return false
    }
    const authorNode = this.addNode(binding.pubkey, 'p')
    const slot = this.bindingsIndex.get(binding.addressKey)
    const previous = slot === undefined ? null : this.bindingsList[slot] // Read before the replace
    const index = this.addBinding(binding)
    if (index === null) return false
    if (previous?.p) this.dropIncomingBinding(previous.p, index)
    const avatar = binding.i.toLowerCase()
    const slots = this.avatarBindings.get(avatar)
    if (slots) slots.add(index)
    else this.avatarBindings.set(avatar, new Set([index]))
    if (!authorNode.bindings) authorNode.bindings = new Set()
    if (binding.p) {
      authorNode.bindings.add(index)
      const boundNode = this.addNode(binding.p, 'p')
      if (!boundNode.incomingBindings) boundNode.incomingBindings = new Set()
      boundNode.incomingBindings.add(index)
    } else if (saysNoBinding(binding)) {
      authorNode.bindings.add(index)
    } else {
      authorNode.bindings.delete(index)
    }
    this.eventAddedSinceLastSave++
    return true
  }

  removeBinding(binding: IBindingEvent): boolean {
    if (!binding.addressKey) return false
    const index = this.bindingsIndex.get(binding.addressKey)
    if (index === undefined) return false
    const author = this.getNode(binding.pubkey)
    author?.bindings?.delete(index)
    const existing = this.bindingsList[index]
    if (existing?.p) this.dropIncomingBinding(existing.p, index)
    const avatar = binding.i.toLowerCase()
    const slots = this.avatarBindings.get(avatar)
    slots?.delete(index)
    if (slots?.size === 0) this.avatarBindings.delete(avatar)
    this.bindingsList[index] = null
    this.bindingsIndex.delete(binding.addressKey)
    this.eventRemovedSinceLastSave++
    return true
  }

  getAllContextIndexes(context: string, kinds: number[]): number[] {
    const result: number[] = []
    for (const kind of kinds) {
      result.push(...this.getContextIndexes(context, kind))
    }
    return result
  }

  getContextIndexes(context: string, kind: number): number[] {
    const result: number[] = []
    for (const key of contextIndexKeys(kind, context)) {
      const index = this.contextIndex.get(key)
      if (index !== undefined) result.push(index)
    }
    return result
  }

  /**
   * Same author, subject, and kind: a specific scope replaces `*`, and `*`
   * does not replace a specific scope. Context is not part of this check.
   * A bound `user:id` shares the pubkey node, so match the edge subject
   * string — the node index alone would collapse those two statements.
   */
  private preferSpecificScope(
    author: Node,
    subjectIndex: number,
    trust: ITrustEvent,
  ): boolean {
    const incoming = trust.s
    const subject = edgeSubject(trust)?.id.toLowerCase()
    const existing = this.edgesToSubject(author, subjectIndex, trust.kind).filter(
      (edge) => !subject || edgeSubject(edge)?.id.toLowerCase() === subject,
    )
    const specific = existing.some((edge) => edge.s !== '' && edge.s !== '*')
    if ((incoming === '' || incoming === '*') && specific) return false
    if (incoming !== '' && incoming !== '*' && isActiveStatement(trust)) {
      for (const edge of existing) {
        if (edge.s === '*') this.removeTrustEvent(edge)
      }
    }
    return true
  }

  private edgesToSubject(
    author: Node,
    subjectIndex: number,
    kind: number,
  ): IEdge[] {
    const found: IEdge[] = []
    for (const peerMap of author.outbound.values()) {
      const indexes = peerMap.get(subjectIndex)
      if (!indexes) continue
      for (const edgeIndex of indexes) {
        const edge = this.edgesList[edgeIndex]
        if (edge && edge.kind === kind) found.push(edge)
      }
    }
    return found
  }

  private edgePayload(edge: IEdge): GraphTrustEdgePayload {
    const trustValue = trustEdgeValue(edge)
    const score =
      edge.kind === RATING_STATEMENT_KIND ? ratingEdgeScore(edge) : undefined
    return {
      addressKey: edge.addressKey,
      dTag: edge.d,
      author: edge.pubkey,
      kind: edge.kind,
      value: trustValue ?? 0,
      ...(score !== undefined ? { score } : {}),
      context: edge.c,
      createdAt: edge.created_at,
      eventId: edge.id,
      ...(edge.x !== undefined ? { activate: edge.x } : {}),
      ...(edge.y !== undefined ? { expire: edge.y } : {}),
      ...(edge.content !== undefined ? { content: edge.content } : {}),
    }
  }

  private connections(
    nodeId: string,
    direction: 'out' | 'in',
    options: GraphTrustConnectionOptions = {},
  ): GraphTrustConnectionPayload[] {
    const node = this.getNode(nodeId.toLowerCase())
    if (!node) return []

    const now = options.now ?? Math.floor(Date.now() / 1000)
    const kind = options.kind ?? TRUST_STATEMENT_KIND
    const seen = new Set<string>()
    const result: GraphTrustConnectionPayload[] = []
    const contextIndexes = this.getContextIndexes(options.context ?? '', kind)

    for (const contextIndex of contextIndexes) {
      const peerMap = node[direction === 'out' ? 'outbound' : 'inbound'].get(
        contextIndex,
      )
      if (!peerMap) continue

      for (const [peerIndex, edgeIndex] of eachPeerEdge(peerMap)) {
        const edge = this.edgesList[edgeIndex]
        if (!edge || edge.kind !== kind) continue
        if (!options.includeInactive && !isValidAt(edge, now)) continue
        if (kind === TRUST_STATEMENT_KIND) {
          const value = trustEdgeValue(edge)
          if (value === undefined) continue
          if (options.value !== undefined && value !== options.value) {
            continue
          }
        } else if (!isActiveStatement(edge)) {
          continue
        }

        const peerNode = this.nodesList[peerIndex]
        if (!peerNode) continue

        const authorNode = direction === 'out' ? node : peerNode
        const subjectNode = direction === 'out' ? peerNode : node
        if (options.subjectType && subjectNode.type !== options.subjectType) {
          continue
        }

        const key = `${authorNode.index}:${subjectNode.index}:${edgeIndex}`
        if (seen.has(key)) continue
        seen.add(key)

        result.push({
          author: authorNode.id,
          subject: subjectNode.id,
          subjectType: subjectNode.type,
          edge: this.edgePayload(edge),
        })
      }
    }

    return result
  }

  out(
    authorId: string,
    options: GraphTrustConnectionOptions = {},
  ): GraphTrustConnectionPayload[] {
    return this.connections(authorId, 'out', options)
  }

  in(
    subjectId: string,
    options: GraphTrustConnectionOptions = {},
  ): GraphTrustConnectionPayload[] {
    return this.connections(subjectId, 'in', options)
  }

  addNode(id: string, type: SubjectType): Node {
    const normalized = id.toLowerCase()
    const mapped = this.iToP.get(normalized)
    if (mapped) {
      const pNode = this.addNode(mapped, 'p')
      this.nodesIndex.set(normalized, pNode.index)
      return pNode
    }
    const index = this.nodesIndex.get(normalized)
    if (index !== undefined) {
      const node = this.nodesList[index]
      if (node) return node
    }
    if (type === 'p') {
      const iKeys = this.pToI.get(normalized)
      if (iKeys) {
        for (const iKey of iKeys) {
          const iIndex = this.nodesIndex.get(iKey)
          if (iIndex === undefined) continue
          const iNode = this.nodesList[iIndex]
          if (iNode && iNode.type === 'i' && iNode.id === iKey) {
            return this.convertIToP(iNode, normalized)
          }
        }
      }
    }
    return this.createNode(normalized, type)
  }

  getNode(id: string): Node | null {
    const normalized = id.toLowerCase()
    let index = this.nodesIndex.get(normalized)
    if (index === undefined) {
      const mapped = this.iToP.get(normalized) // If the node is an domain specific id, map it to a npub
      if (mapped) index = this.nodesIndex.get(mapped)
    }
    if (index === undefined) return null 
    return this.nodesList[index] ?? null
  }

  createNode(id: string, type: SubjectType): Node {
    const node = new Node(id.toLowerCase(), type)
    node.index = this.nodesList.push(node) - 1
    this.nodesIndex.set(node.id, node.index)
    this.eventAddedSinceLastSave++
    return node
  }


  addEdge(trust: ITrustEvent): number | null {
    if (!trust.addressKey) return null
    const key = trust.addressKey
    
    let index = this.edgesIndex.get(key)
    if (index !== undefined) {
      const existing = this.edgesList[index]
      if (!existing) return null // Return should never happen
      if (shouldReplaceEdge(existing, trust) === 'ignore') return null
      this.edgesList[index] = trust // Overwrite the existing edge with the new one
    } else {
      index = this.edgesList.push(trust) - 1
      this.edgesIndex.set(key, index)
      
    }
    trust.index = index
    return index
  }

  /** Take one binding off the to list of the npub it named. */
  private dropIncomingBinding(pubkey: string, index: number): void {
    const node = this.getNode(pubkey)
    if (!node?.incomingBindings) return
    node.incomingBindings.delete(index)
    if (node.incomingBindings.size === 0) node.incomingBindings = undefined
  }

  addBinding(binding: IBindingEvent): number | null {
    if (!binding.addressKey) return null
    const key = binding.addressKey
    let index = this.bindingsIndex.get(key)
    if (index !== undefined) {
      const existing = this.bindingsList[index]
      if (!existing) return null
      if (shouldReplaceEdge(existing, binding) === 'ignore') return null
      this.bindingsList[index] = binding
    } else {
      index = this.bindingsList.push(binding) - 1
      this.bindingsIndex.set(key, index)
    }
    binding.index = index
    return index
  }

  removeEdge(addressKey: string): IEdge | null {
    const index = this.edgesIndex.get(addressKey)
    if (index === undefined) return null
    const edge = this.edgesList[index]
    if (!edge) return null
    this.unlinkEdge(index)
    this.edgesList[index] = null
    this.edgesIndex.delete(addressKey)
    return edge
  }

  applyContext(context: string, kind: number): number {
    return this.addContext(contextKey(kind, context))
  }

  getContextIndex(context: string, kind: number): number | undefined {
    return this.contextIndex.get(contextKey(kind, context))
  }

  addContext(context: string): number {
    const existing = this.contextIndex.get(context)
    if (existing !== undefined) return existing
    const index = this.contextList.push(context) - 1
    this.contextIndex.set(context, index)
    return index
  }

  /** Move edges whose subject is this X id from the previous pubkey onto the new one. */
  private rebindSubjectEdges(iKey: string, oldPubkey: string): void {
    const oldIndex = this.nodesIndex.get(oldPubkey)
    const oldNode = oldIndex !== undefined ? this.nodesList[oldIndex] : null
    if (!oldNode) {
      if (this.nodesIndex.get(iKey) !== undefined) this.nodesIndex.delete(iKey)
      return
    }

    const edgeIndexes: number[] = []
    const seen = new Set<number>()
    for (const peerMaps of [oldNode.inbound, oldNode.outbound]) {
      for (const peers of peerMaps.values()) {
        for (const indexes of peers.values()) {
          for (const edgeIndex of indexes) {
            if (seen.has(edgeIndex)) continue
            const edge = this.edgesList[edgeIndex]
            if (!edge || edgeSubject(edge)?.id.toLowerCase() !== iKey) continue
            seen.add(edgeIndex)
            edgeIndexes.push(edgeIndex)
          }
        }
      }
    }

    if (edgeIndexes.length === 0) {
      if (this.nodesIndex.get(iKey) === oldNode.index) this.nodesIndex.delete(iKey)
      return
    }

    const newNode = this.addNode(iKey, 'i')
    for (const edgeIndex of edgeIndexes) {
      this.moveReboundEdge(edgeIndex, oldNode, newNode)
    }
  }

  private moveReboundEdge(edgeIndex: number, oldNode: Node, newNode: Node): void {
    const edge = this.edgesList[edgeIndex]
    if (!edge) return
    const authorNode = this.getNode(edge.pubkey)
    if (!authorNode) return
    const contextIndex = this.getContextIndex(edge.c, edge.kind as ScoreKind)
    if (contextIndex === undefined) return

    const outMap = authorNode.outbound.get(contextIndex)
    if (outMap) {
      removePeerEdge(outMap, oldNode.index, edgeIndex)
      if (outMap.size === 0) authorNode.outbound.delete(contextIndex)
    }
    const inMap = oldNode.inbound.get(contextIndex)
    if (inMap) {
      removePeerEdge(inMap, authorNode.index, edgeIndex)
      if (inMap.size === 0) oldNode.inbound.delete(contextIndex)
    }
    authorNode.addOut(contextIndex, newNode.index, edgeIndex)
    newNode.addIn(contextIndex, authorNode.index, edgeIndex)
  }

  private convertIToP(node: Node, pubkey: string): Node {
    const oldId = node.id
    this.nodesIndex.delete(oldId)
    node.id = pubkey.toLowerCase()
    node.type = 'p'
    this.nodesIndex.set(node.id, node.index)
    this.nodesIndex.set(oldId, node.index)
    return node
  }

  private absorbINodeIntoP(iNode: Node, pNode: Node): void {
    this.retargetPeerIndexes(iNode.index, pNode.index)
    this.nodesIndex.delete(iNode.id)
    this.nodesIndex.set(iNode.id, pNode.index)
    this.nodesList[iNode.index] = null
  }

  private retargetPeerIndexes(fromIndex: number, toIndex: number): void {
    const fromNode = this.nodesList[fromIndex]
    if (!fromNode) return
    for (const [ctxIdx, peers] of fromNode.inbound) {
      for (const [authorIdx, edgeIndexes] of peers) {
        const author = this.nodesList[authorIdx]
        if (!author) continue
        const outMap = author.outbound.get(ctxIdx)
        const fromEdges = outMap?.get(fromIndex)
        if (outMap && fromEdges) {
          outMap.delete(fromIndex)
          const toEdges = outMap.get(toIndex) ?? []
          for (const edgeIdx of fromEdges) {
            if (!toEdges.includes(edgeIdx)) toEdges.push(edgeIdx)
          }
          outMap.set(toIndex, toEdges)
        }
        const target = this.nodesList[toIndex]
        if (!target) continue
        let targetIn = target.inbound.get(ctxIdx)
        if (!targetIn) {
          targetIn = new Map()
          target.inbound.set(ctxIdx, targetIn)
        }
        const existing = targetIn.get(authorIdx) ?? []
        for (const edgeIdx of edgeIndexes) {
          if (!existing.includes(edgeIdx)) existing.push(edgeIdx)
        }
        targetIn.set(authorIdx, existing)
      }
    }
    for (const [ctxIdx, peers] of fromNode.outbound) {
      for (const [peerIdx, edgeIndexes] of peers) {
        const peer = this.nodesList[peerIdx]
        if (!peer) continue
        const inMap = peer.inbound.get(ctxIdx)
        const fromEdges = inMap?.get(fromIndex)
        if (inMap && fromEdges) {
          inMap.delete(fromIndex)
          const toEdges = inMap.get(toIndex) ?? []
          for (const edgeIdx of fromEdges) {
            if (!toEdges.includes(edgeIdx)) toEdges.push(edgeIdx)
          }
          inMap.set(toIndex, toEdges)
        }
        const target = this.nodesList[toIndex]
        if (!target) continue
        let targetOut = target.outbound.get(ctxIdx)
        if (!targetOut) {
          targetOut = new Map()
          target.outbound.set(ctxIdx, targetOut)
        }
        const existing = targetOut.get(peerIdx) ?? []
        for (const edgeIdx of edgeIndexes) {
          if (!existing.includes(edgeIdx)) existing.push(edgeIdx)
        }
        targetOut.set(peerIdx, existing)
      }
    }
    fromNode.inbound.clear()
    fromNode.outbound.clear()
  }

  private resolvedSubjectId(edge: IEdge): string | undefined {
    const subject = edgeSubject(edge)?.id
    if (!subject) return undefined
    const mapped = this.iToP.get(subject)
    return (mapped ?? subject).toLowerCase()
  }

  private unlinkEdge(index: number): void {
    const edge = this.edgesList[index]
    if (!edge) return
    const authorNode = this.getNode(edge.pubkey)
    const subjectId = this.resolvedSubjectId(edge)
    const subjectNode = subjectId ? this.getNode(subjectId) : null
    const contextIndex = this.getContextIndex(edge.c, edge.kind as ScoreKind)
    // if (authorNode && index !== undefined) authorNode.edges.delete(index) // Why did I add this?
    if (!authorNode || !subjectNode || contextIndex === undefined) return
    const outMap = authorNode.outbound.get(contextIndex)
    if (outMap) {
      removePeerEdge(outMap, subjectNode.index, index)
      if (outMap.size === 0) authorNode.outbound.delete(contextIndex)
    }
    const inMap = subjectNode.inbound.get(contextIndex)
    if (inMap) {
      removePeerEdge(inMap, authorNode.index, index)
      if (inMap.size === 0) subjectNode.inbound.delete(contextIndex)
    }
  }
}
