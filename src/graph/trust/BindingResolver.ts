/**
 * Trust walk. Returns Score[] (no ApiEnvelope). Default followTrustThreshold = 75.
 *
 * Iterator over the resolveMulti walk. `start` loads one observer and any
 * number of subjects. `next` runs one degree. `found` is set when any subject
 * has evidence. `result` reads the scores. For `format: 'path'`, each found
 * subject is backtracked until the observer, a score with no edges, or a
 * score already recorded.
 *
 * Bindings (docs/binding-resolution.md): each visited signer pushes its kind
 * 37911 claims onto the avatar they name. Avatars in the layer bind with one
 * lookup. A claim recorded later wakes the avatar it names, so a bound signer
 * can bind a sibling (sideways) and a later degree can bind an avatar the walk
 * left unbound. Nothing rescans the layer. `bindings.follow` is the weakest
 * evidence that may lead from an avatar to its npub.
 *
 * An avatar and its npub are one person. Each author has one vote about a
 * person: the current of their kind 37910 on the avatar and their kind 37909
 * on the npub (`currentStatement`). For a hop that is `AvatarScore.leadsTo`.
 * For an avatar that is asked about it is `PersonSubject`.
 */

import { currentStatement, IEdge, isValidAt, trustEdgeValue } from './Edge'
import type { Graph } from './Graph'
import type { IResolveStrategy, IResolveStrategyOptions, ScoreKind } from './IResolveStrategy'
import {
  IAvatarScore,
  IndexScoreMap,
  ITrustScore,
  AvatarScore,
  ScoreFactory,
  SignerScore,
  type IScore,
  type ISignerScore,
  type Score,
} from './Score'

import { TRUST_STATEMENT_KIND } from '../../lib/nostr/kind-37909'
import { RATING_STATEMENT_KIND } from '../../lib/nostr/kind-37914'
import { FOLLOW_TRUST_GREEN_DEFAULT } from '../../shared/wot-follow-trust-threshold'
import { WOT_MAX_DEGREE_HARD_CAP } from '../../shared/wot-max-degree'
import { BINDING_FOLLOW_DEFAULT, type BindingFollow } from '../../shared/wot-binding-follow'
import { Node } from './Node'
import { Bindings, type Link } from './Bindings'
import { AVATAR_TRUST_KIND } from '@lib/nostr'

const MAX_DEPTH = WOT_MAX_DEGREE_HARD_CAP

type LayerMap = Map<number, Map<number, ITrustScore>> // Kind, NodeIndex, Score

/**
 * An avatar subject that a statement about a key may answer. Most subjects are
 * not one: it takes a claim that names a key somebody has a statement about.
 *
 * The binding can be known later than the statements it joins, so the answer is
 * read again on each degree from every author who has spoken, nearest first.
 */
interface PersonSubject {
  score: AvatarScore
  /** Kind 37910 on the avatar, by author. */
  account: Map<number, IEdge>
  /** Kind 37909 on each key a claim names, by author. Keys nobody speaks about are left out. */
  keys: Map<number, Map<number, IEdge>>
  /** Answered, and no later claim can change the answer. */
  settled: boolean
}

const NO_EDGES: ReadonlyMap<number, IEdge> = new Map()

/** Somebody's statement about a subject, and how near that person is. */
export interface OtherStatement {
  edge: IEdge
  /** Of the person. Somebody the asker trusts directly is 1. */
  distance: number
  /** People one step nearer who trust this person. */
  trusters: number
}

/** A walk that looks for people with a statement we want, not for a score. */
interface OthersSearch {
  wanted: number
  accepts: (edge: IEdge) => boolean
  /** Authors who may have one and have not been met. */
  waiting: Set<number>
  met: Map<number, { distance: number; trusters: number }>
  /** It ended before the network did. Whoever still waits may be further out. */
  enough: boolean
}

export class BindingResolver implements IResolveStrategy {
  readonly name = 'graph'

  /** True once any subject has evidence. Stays set for the rest of the walk. */
  found = false
  /** Degrees already opened. */
  degree = 0
  /** Nodes already taken off the frontier. */
  nodeCounter = 0
  subjects: IScore[] = []
  /** Subjects still waiting for evidence. */
  subjectsToProcess: IScore[] = []

  private started = false
  private finished = false
  private options: IResolveStrategyOptions = {}
  private isPath = false
  private includeStatements = false
  private stopWhenFound = true
  private graph: Graph | undefined
  private time = 0
  private observerIndex = 0
  private scoreMap = new IndexScoreMap()
  private scoreKind: ScoreKind = TRUST_STATEMENT_KIND as ScoreKind
  private maxDepth = MAX_DEPTH
  /** Trust context buckets of each hop kind, most specific first. */
  private trustContexts: Array<{ kind: number; indexes: number[] }> = []
  private degreeStarts = 0
  /** Undefined means no scope filter. An empty list matches no scoped edge. */
  private scopes: readonly string[] | undefined
  /** Kind 37911 slots recorded by this walk. */
  private bindings: Bindings | undefined
  /** Nearest Neutral-only pass. Restored when no later degree scores trust or distrust. */
  private neutralHold = new Map<IScore, { neutral: number; edges?: Set<number> }>()
  private followTrustThreshold = FOLLOW_TRUST_GREEN_DEFAULT
  private layer: LayerMap = new Map()
  private avatarExpandSideways = 0
  /** Weakest binding evidence this walk hops through. */
  private follow: BindingFollow = BINDING_FOLLOW_DEFAULT
  /** Avatars the walk met and could not bind. A later claim may still bind them. */
  private waiting = new Map<number, IAvatarScore>()
  /** Avatars a new claim woke, with the sideways depth of that claim's source. */
  private wokenScores: IAvatarScore[] = []
  private wokenDepths: number[] = []
  /** Signers bound in this degree whose claims are not recorded yet, with their sideways depth. */
  private boundSigners: number[] = []
  private boundDepths: number[] = []
  /** Avatars whose claim came too deep for this degree. Woken when the next degree opens. */
  private deferred: IAvatarScore[] = []
  /** Sideways depth of the signer whose claims are being recorded. 0 is a layer signer. */
  private recordDepth = 0
  /** Subjects the asker answered, waiting for what the asker's own trustees say. */
  private circlePending: IScore[] = []
  /** Avatar subjects that a statement about their key may answer. Usually empty. */
  private persons = new Map<IScore, PersonSubject>()
  /** Author → degree where the author spoke. Kept only when there are `persons`. */
  private spoke = new Map<number, number>()
  /**
   * Signers of this degree trusted without `delegate`. Their own ratings count,
   * and the walk stops there. Filled only when ratings are asked for.
   */
  private ratesOnly = new Set<ISignerScore>()
  /** Set for the time of `nearestOthers`. */
  private others: OthersSearch | undefined

  /**
   * Load the walk. Returns false when there is nothing to search
   * (no graph, no observer, or no known subjects).
   */
  start(
    observerId: string,
    subjectIds: string[],
    options: IResolveStrategyOptions = {},
  ): boolean {
    this.found = false
    this.finished = false
    this.started = false
    this.degree = 0
    this.nodeCounter = 0
    this.degreeStarts = 0
    this.subjects = []
    this.subjectsToProcess = []
    this.neutralHold = new Map()
    this.scoreMap = new IndexScoreMap()
    this.graph = undefined
    this.bindings = undefined
    this.options = options
    this.scopes = options.scopes
    this.isPath = options.format === 'path'
    this.includeStatements = this.isPath || options.format === 'statements' // Keep the edges for the path format by default for subjects, currently only used for subjects and is obsolete
    this.stopWhenFound = options.stopWhenFound ?? true
    this.followTrustThreshold = this.options.followTrustThreshold ?? FOLLOW_TRUST_GREEN_DEFAULT
    this.layer = new Map()
    this.avatarExpandSideways = options.bindings?.expand?.sideways ?? 0
    this.follow = options.bindings?.follow ?? BINDING_FOLLOW_DEFAULT
    this.waiting = new Map()
    this.wokenScores = []
    this.wokenDepths = []
    this.boundSigners = []
    this.boundDepths = []
    this.deferred = []
    this.recordDepth = 0
    this.circlePending = []
    this.persons = new Map()
    this.spoke = new Map()
    this.ratesOnly = new Set()
    this.others = undefined

    const graph = options.graph as Graph | undefined
    if (!graph) return false // If the graph is not found, return an empty array, should never happen
    this.graph = graph

    this.time = options.now ?? Math.floor(Date.now() / 1000)
    observerId = observerId.toLowerCase().trim()

    const observerNode = graph.getNode(observerId)
    if (!observerNode) {
      // Somebody who has said nothing yet. A confirmed pair can still be named, see `followedSigner`.
      this.bindings = new Bindings(graph)
      return false
    }

    this.observerIndex = observerNode.index
    this.scoreKind = options.kind ?? TRUST_STATEMENT_KIND as ScoreKind
    const personKeys = this.scoreKind === AVATAR_TRUST_KIND
      ? this.loadPersonKeys(graph, subjectIds, options.scoreContext ?? '')
      : undefined
    this.bindings = new Bindings(this.graph, this.observerIndex)
    if (this.avatarExpandSideways > 0) {
      this.bindings.onClaim = (iIndex) => this.wake(iIndex)
    }
    const observerSignerScore = this.scoreMap.getOrCreate(
      { kind: TRUST_STATEMENT_KIND, nodeIndex: this.observerIndex, degree: 0, keepEdges: this.isPath }
    ) as ISignerScore

    this.maxDepth = Math.min(options.maxDepth ?? MAX_DEPTH, MAX_DEPTH)
    this.trustContexts = [TRUST_STATEMENT_KIND, AVATAR_TRUST_KIND].map((kind) => ({
      kind,
      indexes: graph.getContextIndexes(options.trustContext ?? '', kind),
    }))
    const scoreContextIndexes = graph.getContextIndexes(options.scoreContext ?? '', this.scoreKind) // in the future, it should graph.getContextIndexes(context, scoreKind)

    // A subject can also be a hop, for itself or for the others. The two scores stay apart.
    const subjectScores = new Map<number, ITrustScore>()
    for (const rawSubjectId of subjectIds) {
      const subjectId = rawSubjectId.toLowerCase().trim()

      const subjectNode = graph.getNode(subjectId)
      if (!subjectNode) continue


      const subjectScore = subjectScores.get(subjectNode.index) ?? ScoreFactory({ kind: this.scoreKind, nodeIndex: subjectNode.index, degree: 0, keepEdges: this.includeStatements }) as ITrustScore
      subjectScores.set(subjectNode.index, subjectScore)
      subjectScore.keepEdges = true // Keep the edges for subjects by default, avoid double counting of delegated edges
      subjectScore.subject = subjectId

      const subjectIncomingEdges = this.buildIncomingEdges(
        subjectNode,
        graph,
        this.scoreKind,
        this.time,
        scoreContextIndexes,
        subjectId,
      )
      subjectScore.incomingEdges = subjectIncomingEdges
      this.subjects.push(subjectScore)

      const keys = personKeys?.get(subjectId)
      if (keys && subjectScore instanceof AvatarScore) {
        subjectScore.incomingEdges = new Map() // Read as one person instead, see `answerPerson`
        this.persons.set(subjectScore, { score: subjectScore, account: subjectIncomingEdges, keys, settled: false })
        this.subjectsToProcess.push(subjectScore)
        continue
      }
      if (subjectIncomingEdges.size === 0) continue

      this.subjectsToProcess.push(subjectScore)
    }

    if (this.subjects.length === 0) return false

    // Initialize the observer signer score in the layer
    this.layer = new Map()
    this.layer.set(TRUST_STATEMENT_KIND, new Map())
    this.layer.set(AVATAR_TRUST_KIND, new Map())
    this.layer.get(TRUST_STATEMENT_KIND)!.set(this.observerIndex, observerSignerScore) // Initialize the observer signer score in the layer

    if (options.timeStop) options.timeStop.truncated = undefined
    this.started = true
    return true
  }

  resolve(
    observerId: string,
    subjectId: string,
    options: IResolveStrategyOptions = {},
  ): Score[] {
    return this.resolveMulti(observerId, [subjectId], options)
  }

  resolveMulti(
    observerId: string,
    subjectIds: string[],
    options: IResolveStrategyOptions = {},
  ): Score[] {
    this.start(observerId, subjectIds, options)
    while (this.next()) {
      // One degree per call. The loop is the same walk as a single next() series.
    }
    this.finished = true

    return this.result()
  }

  /**
   * What others said about one subject, nearest first, whether the asker answered
   * it or not. The same people may speak as for the score, by the same walk. It
   * stops at the degree that has `wanted` statements, and does not start when
   * nobody made one that `accepts` takes. Within a degree those whom most people
   * trust come first, then the newest.
   */
  nearestOthers(
    observerId: string,
    subjectId: string,
    options: IResolveStrategyOptions,
    wanted: number,
    accepts: (edge: IEdge) => boolean,
  ): { found: OtherStatement[]; more: boolean } {
    const none = { found: [], more: false }
    const walk = { ...options, format: 'default' as const, stopWhenFound: true, circle: false }
    if (!this.start(observerId, [subjectId], walk)) return none
    const subject = this.subjects[0]!
    const person = this.persons.get(subject)
    const sources = person
      ? [person.account, ...person.keys.values()]
      : [subject.incomingEdges ?? NO_EDGES]
    const waiting = new Set<number>()
    for (const edges of sources) {
      for (const [author, edge] of edges) {
        if (author === this.observerIndex || author === subject.subjectIndex) continue
        if (accepts(edge)) waiting.add(author)
      }
    }
    if (waiting.size > 0) {
      this.others = { wanted, accepts, waiting, met: new Map(), enough: false }
      while (this.next()) {
        // One degree per call, as in `resolveMulti`.
      }
    }
    this.finished = true
    if (!this.others) return none
    const found = this.othersFound(this.others).sort(
      (left, right) =>
        left.distance - right.distance ||
        right.trusters - left.trusters ||
        right.edge.created_at - left.edge.created_at ||
        left.edge.id.localeCompare(right.edge.id),
    )
    return {
      found: found.slice(0, wanted),
      more: found.length > wanted || (this.others.enough && this.others.waiting.size > 0),
    }
  }


  /**
   * Run one degree of the search.
   * Returns false when the walk cannot take another step.
   */
  next(): boolean {

    const layer = this.layer

    if (!this.openDegree(layer)) return false

    const signerLayer = layer.get(TRUST_STATEMENT_KIND) ?? new Map()
    const avatarLayer = layer.get(AVATAR_TRUST_KIND) ?? new Map()

    this.filterSigners(signerLayer) // Filter out scores that do not meet the threshold by setting the visited flag to true
    this.loadSignerBindings(signerLayer)

    // Bind the avatars in this layer, then any avatar a new claim woke
    this.bindAvatars(avatarLayer)

    if (this.others) {
      if (this.meetOthers(this.others, signerLayer, avatarLayer)) {
        this.subjectsToProcess = [] // Nothing left to ask, so no further degree opens
        return true
      }
      this.layer = this.expandLayer(signerLayer, avatarLayer)
      return true
    }

    // Match the subjects to the scores in the layer
    this.matchSubjects(signerLayer, avatarLayer)
    this.matchCircle(signerLayer, avatarLayer)

    if (this.releaseFoundSubjects() && this.stopWhenFound && this.circlePending.length === 0) return true // We got a hit!

    // The people one step further are never asked, and there are more of them than of all the others.
    if (this.degree >= this.maxDepth) return true
    this.layer = this.expandLayer(signerLayer, avatarLayer)

    return true // Not finished, continue the walk
  }

  /** Deadline, then open this degree and clear evidence found on earlier hops. */
  private openDegree(layer: LayerMap): boolean {
    if (!this.started || this.finished) return false

    const layerSize = (layer.get(TRUST_STATEMENT_KIND)?.size ?? 0) + (layer.get(AVATAR_TRUST_KIND)?.size ?? 0)
    this.nodeCounter += layerSize

    if (this.degree >= this.maxDepth || layerSize === 0) return false
    const settled = this.subjectsToProcess.length === 0 && this.stopWhenFound
    if (settled && this.circlePending.length === 0) return false

    this.degreeStarts += 1
    if (this.options.deadline !== undefined && this.degreeStarts > this.options.deadline) {
      if (this.options.timeStop && !settled) this.options.timeStop.truncated = 'time' // Every answer is in, only the circle is missing
      return false
    }

    this.degree++
    this.ratesOnly.clear()

    for (const subject of this.subjectsToProcess) {
      if (this.persons.has(subject)) continue // Read again from every author on each degree
      this.holdNeutral(subject)
      subject.reset()
    }
    return true
  }

  /** Degree of the nodes in the open layer. The asker is 0. */
  private layerDegree(): number {
    return this.degree - 1
  }

  private asksRatings(): boolean {
    return this.scoreKind === (RATING_STATEMENT_KIND as ScoreKind)
  }

  /** Check all the incoming edges of each subject against nodes in the queue. */
  private matchSubjects(signerLayer: Map<number, ISignerScore>, avatarLayer: Map<number, IAvatarScore>): void {

    const matchSubject = (score: ITrustScore): void => {
      if (this.persons.size > 0 && !this.spoke.has(score.subjectIndex)) {
        this.spoke.set(score.subjectIndex, this.degree)
      }
      for (const subject of this.subjectsToProcess) {
        if (score.subjectIndex === subject.subjectIndex) continue // Self-loops are not evidence
        const edge = subject.incomingEdges?.get(score.subjectIndex)
        if (!edge) continue // If the edge is not found connecting the current node to the subject, continue

        subject.add(edge) // Connection found, add the edge to the subject score
        subject.degree = this.degree
        if (subject.count > 0) this.found = true
      }
    }

    for (const score of avatarLayer.values()) {
      if (score.visited) continue // If the signer score has been visited, continue next node
      if (!score.signerScore) continue // If the score does not have a signer score, continue next node
      matchSubject(score.signerScore)
    }

    for (const score of signerLayer.values()) {
      if (score.visited) continue // If the score has been visited, continue next node
      matchSubject(score as ISignerScore)
    }

    for (const score of this.ratesOnly) matchSubject(score)

    for (const subject of this.subjectsToProcess) {
      const person = this.persons.get(subject)
      if (!person) continue
      this.answerPerson(person)
      if (subject.count > 0) this.found = true
    }
  }

  /**
   * The keys that claims name for these avatars, with the statements about
   * each. An avatar with none is not in the map and is read as before. One that
   * nobody has a statement about gets a node here, so its key can answer.
   */
  private loadPersonKeys(
    graph: Graph,
    subjectIds: readonly string[],
    context: string,
  ): Map<string, Map<number, Map<number, IEdge>>> {
    const result = new Map<string, Map<number, Map<number, IEdge>>>()
    const contextIndexes = graph.getContextIndexes(context, TRUST_STATEMENT_KIND)
    if (contextIndexes.length === 0) return result
    for (const rawSubjectId of subjectIds) {
      const subjectId = rawSubjectId.toLowerCase().trim()
      if (result.has(subjectId)) continue
      const claimed = graph.claimedKeys(subjectId)
      if (this.follow === 'bio') {
        const named = graph.identityLinks.get(subjectId)
        if (named) claimed.add(named)
      }
      const keys = new Map<number, Map<number, IEdge>>()
      for (const pubkey of claimed) {
        const node = graph.getNode(pubkey)
        if (!node) continue
        const edges = this.buildIncomingEdges(node, graph, TRUST_STATEMENT_KIND, this.time, contextIndexes)
        edges.delete(node.index) // A key's word about itself is not evidence
        if (edges.size > 0) keys.set(node.index, edges)
      }
      if (keys.size === 0) continue
      if (!graph.getNode(subjectId)) graph.addNode(subjectId, 'i')
      result.set(subjectId, keys)
    }
    return result
  }

  /** The current statement of this author about the person, and nothing about itself. */
  private personEdge(person: PersonSubject, author: number): IEdge | undefined {
    if (author === person.score.subjectIndex) return undefined
    const link = this.bindings!.signerFor(person.score.subjectIndex, this.follow)
    const key = link ? person.keys.get(link.pIndex)?.get(author) : undefined
    return currentStatement(person.account.get(author), key)
  }

  /**
   * Read the person from every author who has spoken so far. The nearest trust
   * or distrust answers. Neutral answers only when nobody says more.
   */
  private answerPerson(person: PersonSubject): void {
    const { score, account } = person
    const link = this.bindings!.signerFor(score.subjectIndex, this.follow)
    const key = (link && person.keys.get(link.pIndex)) ?? NO_EDGES
    let scored = Number.POSITIVE_INFINITY
    let neutral = Number.POSITIVE_INFINITY
    const said: Array<[number, IEdge]> = []
    const hear = (author: number, edge: IEdge | undefined): void => {
      const degree = this.spoke.get(author)
      if (degree === undefined || !edge || author === score.subjectIndex) return
      if (trustEdgeValue(edge) === 0) neutral = Math.min(neutral, degree)
      else scored = Math.min(scored, degree)
      said.push([degree, edge])
    }
    for (const [author, edge] of account) hear(author, currentStatement(edge, key.get(author)))
    for (const [author, edge] of key) {
      if (!account.has(author)) hear(author, edge)
    }
    score.reset()
    const nearest = scored < Number.POSITIVE_INFINITY ? scored : neutral
    for (const [degree, edge] of said) {
      if (degree === nearest) score.add(edge)
    }
    score.degree = said.length > 0 ? nearest : 0
    person.settled = score.count > 0 && !this.mayRebind(person)
  }

  /**
   * The avatar has no settled key yet, and somebody at least as near as the
   * answer has a statement about a key that a claim names. If the walk comes to
   * believe that claim, the answer changes, so it goes on.
   */
  private mayRebind(person: PersonSubject): boolean {
    if (this.bindings!.settled(person.score.subjectIndex, this.follow)) return false
    for (const edges of person.keys.values()) {
      for (const author of edges.keys()) {
        const degree = this.spoke.get(author)
        if (degree !== undefined && degree <= person.score.degree) return true
      }
    }
    return false
  }

  /**
   * What the asker's own trustees say about a subject the asker answered.
   * The first degree notes those subjects, the second one asks its layer, and
   * no later degree is asked. The subject's score is not touched.
   */
  private matchCircle(signerLayer: Map<number, ISignerScore>, avatarLayer: Map<number, IAvatarScore>): void {
    if (!this.options.circle || this.degree > 2) return
    if (this.degree === 1) {
      this.circlePending = this.subjectsToProcess.filter((subject) => subject.count > 0)
      return // `result` reads the circle of a person, whose key may still be unknown here
    }
    if (this.circlePending.length === 0) return

    const signers = new Set<ISignerScore>() // A key that is trusted and bound counts once
    for (const score of avatarLayer.values()) {
      if (!score.visited && score.signerScore) signers.add(score.signerScore)
    }
    for (const score of signerLayer.values()) {
      if (!score.visited) signers.add(score)
    }
    for (const subject of this.circlePending) {
      if (this.persons.has(subject)) continue
      const circle = new Set<number>()
      for (const signer of signers) {
        if (signer.subjectIndex === this.observerIndex) continue
        if (signer.subjectIndex === subject.subjectIndex) continue // Self-loops are not evidence
        if (speaksFor(signer, subject.subjectIndex)) continue
        const edge = subject.incomingEdges?.get(signer.subjectIndex)
        if (edge?.index !== undefined) circle.add(edge.index)
      }
      subject.circle = circle
    }
    this.circlePending = []
  }

  /**
   * Note which of the wanted authors speak in this degree. Only they are looked
   * up, so a large layer costs nothing. Returns true when the walk can end.
   */
  private meetOthers(
    others: OthersSearch,
    signerLayer: Map<number, ISignerScore>,
    avatarLayer: Map<number, IAvatarScore>,
  ): boolean {
    const subject = this.subjects[0]!
    for (const author of others.waiting) {
      const signer = this.speakerNow(author, signerLayer, avatarLayer)
      if (!signer) continue
      others.waiting.delete(author)
      if (speaksFor(signer, subject.subjectIndex)) continue
      others.met.set(author, {
        distance: this.layerDegree(),
        trusters: this.trustersOf(signer),
      })
    }
    const person = this.persons.get(subject)
    if (this.degree < this.maxDepth && person && this.keyMayFollow(person, others)) return false
    others.enough = this.othersFound(others).length >= others.wanted
    return others.enough || others.waiting.size === 0 || this.degree >= this.maxDepth
  }

  /** The signer behind this node, when the walk lets it speak in the open degree. */
  private speakerNow(
    author: number,
    signerLayer: Map<number, ISignerScore>,
    avatarLayer: Map<number, IAvatarScore>,
  ): ISignerScore | undefined {
    const inLayer = signerLayer.get(author)
    if (inLayer && !inLayer.visited) return inLayer
    const signer = this.scoreMap.getSigner(author)
    if (!signer) return undefined
    if (this.ratesOnly.has(signer)) return signer
    for (const link of signer.avatars ?? []) {
      const avatar = avatarLayer.get(link.iIndex)
      if (avatar && !avatar.visited && avatar.signerScore === signer) return signer
    }
    return undefined
  }

  /** People who trust this person, by the key or by an X account of it. */
  private trustersOf(signer: ISignerScore): number {
    let most = signer.trust
    for (const link of signer.avatars ?? []) {
      const avatar = this.scoreMap.getAvatar(link.iIndex)
      if (avatar) most = Math.max(most, avatar.trustersWith(signer))
    }
    return most
  }

  /** Somebody who was met speaks about a key that a later claim may bind to the account. */
  private keyMayFollow(person: PersonSubject, others: OthersSearch): boolean {
    if (this.bindings!.settled(person.score.subjectIndex, this.follow)) return false
    for (const edges of person.keys.values()) {
      for (const author of edges.keys()) if (others.met.has(author)) return true
    }
    return false
  }

  private othersFound(others: OthersSearch): OtherStatement[] {
    const subject = this.subjects[0]!
    const person = this.persons.get(subject)
    const found: OtherStatement[] = []
    const own = this.bindings!.signerFor(subject.subjectIndex, this.follow)?.pIndex
    for (const [author, who] of others.met) {
      if (author === own) continue // Its word about itself
      const edge = person ? this.personEdge(person, author) : subject.incomingEdges?.get(author)
      if (edge && others.accepts(edge)) found.push({ edge, ...who })
    }
    return found
  }

  /** What the asker's own trustees say about a person the asker answered. */
  private readPersonCircles(): void {
    if (!this.options.circle) return
    for (const person of this.persons.values()) {
      const { score } = person
      if (score.count === 0 || score.degree !== 1) continue
      const own = this.bindings!.signerFor(score.subjectIndex, this.follow)?.pIndex
      const circle = new Set<number>()
      for (const [author, degree] of this.spoke) {
        if (degree !== 2 || author === own) continue
        const edge = this.personEdge(person, author)
        if (edge?.index !== undefined) circle.add(edge.index)
      }
      score.circle = circle
    }
  }

  /** Drop subjects that received evidence this degree. Returns true when none remain. */
  private releaseFoundSubjects(): boolean {
    this.subjectsToProcess = this.subjectsToProcess.filter((subject) => {
      const person = this.persons.get(subject)
      return person ? !person.settled : subject.count === 0
    })
    return this.subjectsToProcess.length === 0
  }

  private filterSigners(signers: Map<number, ISignerScore>): void {
    for (const score of signers.values()) {
      if (this.observerIndex === score.subjectIndex) continue // Self is always trusted
      const trusted = score.meetsThreshold(this.followTrustThreshold)
      if (trusted && score.delegated) continue // If the score meets the threshold, continue
      if (trusted && this.asksRatings()) this.ratesOnly.add(score)
      score.visited = true
    }
  }

  /** Record the kind 37911 claims of every signer allowed to speak in this layer. */
  private loadSignerBindings(signers: Map<number, ISignerScore>): void {
    this.recordDepth = 0
    const degree = this.layerDegree()
    for (const [nodeIndex, score] of signers.entries()) {
      if (score.visited) continue // If the score has been visited, continue next node
      this.bindings!.addNode(nodeIndex, degree)
    }
  }

  /**
   * Bind every avatar in this layer from the claims recorded when the degree
   * opened, then drain: record the claims of the signers just bound, bind the
   * avatars those claims woke, repeat. Claims are pushed to the avatar they
   * name, so no avatar searches and the layer is read once. `sideways` is the
   * depth of that chain inside one degree. A key that only a bio names is
   * the weakest evidence, so it is tried last, on what no claim could bind.
   */
  private bindAvatars(avatarLayer: Map<number, IAvatarScore>): void {
    for (const score of this.deferred) {
      this.wokenScores.push(score)
      this.wokenDepths.push(0) // That claim is recorded now
    }
    this.deferred = []

    for (const score of avatarLayer.values()) {
      if (score.visited || score.signerLink) continue
      this.tryBind(score, 0, avatarLayer)
    }
    this.drainBindings(avatarLayer)

    if (this.follow !== 'bio') return
    for (const score of avatarLayer.values()) {
      if (score.visited || score.signerLink) continue
      this.tryBind(score, 0, avatarLayer, 'bio')
    }
    this.drainBindings(avatarLayer)
  }

  /** Record the claims of signers just bound, bind the avatars those woke, repeat. */
  private drainBindings(avatarLayer: Map<number, IAvatarScore>): void {
    const degree = this.layerDegree()
    while (this.boundSigners.length > 0 || this.wokenScores.length > 0) {
      while (this.boundSigners.length > 0) {
        const pIndex = this.boundSigners.pop()!
        this.recordDepth = this.boundDepths.pop()!
        this.bindings!.addNode(pIndex, degree)
      }
      while (this.wokenScores.length > 0) {
        const score = this.wokenScores.pop()!
        const depth = this.wokenDepths.pop()!
        if (score.signerLink) continue
        this.tryBind(score, depth, avatarLayer)
      }
    }
  }

  /**
   * One lookup. An unbound avatar waits for a later claim. A bound avatar
   * joins this layer through its signer. The signer's own claims are
   * recorded by the drain, one sideways step deeper.
   */
  private tryBind(
    score: IAvatarScore,
    depth: number,
    avatarLayer: Map<number, IAvatarScore>,
    follow: BindingFollow = this.follow === 'bio' ? 'network' : this.follow,
  ): void {
    const link = this.bindings!.signerFor(score.subjectIndex, follow)
    if (!link) {
      if (this.bindings!.onClaim) this.waiting.set(score.subjectIndex, score)
      return
    }

    const signerScore = this.scoreMap.getOrCreate({ kind: TRUST_STATEMENT_KIND, nodeIndex: link.pIndex, degree: this.layerDegree(), keepEdges: this.isPath }) as ISignerScore
    const validDegree = signerScore.degree >= score.degree

    this.waiting.delete(score.subjectIndex)
    score.signerLink = link
    score.signerScore = signerScore
    const bound = signerScore.avatars ?? new Set<Link>()
    bound.add(link)
    signerScore.avatars = bound
    avatarLayer.set(score.subjectIndex, score) // A woken avatar joins this layer. Members are already here.

    score.leads = validDegree && !signerScore.expanded && score.leadsTo(signerScore, this.followTrustThreshold)
    if (score.leads) {
      this.boundSigners.push(link.pIndex)
      this.boundDepths.push(depth + 1)
    } else {
      score.visited = true // A signer already expanded, or not trusted enough to expand through
      if (
        this.asksRatings() && validDegree && !signerScore.expanded &&
        score.speaksAs(signerScore, this.followTrustThreshold)
      ) {
        this.ratesOnly.add(signerScore)
      }
    }
  }

  /**
   * A claim named a waiting avatar. Queue it for this degree when the claim's
   * source is within the sideways depth, else for the next degree.
   */
  private wake(iIndex: number): void {
    const score = this.waiting.get(iIndex)
    if (!score) return
    this.waiting.delete(iIndex)
    if (this.recordDepth > this.avatarExpandSideways) {
      this.deferred.push(score)
      return
    }
    this.wokenScores.push(score)
    this.wokenDepths.push(this.recordDepth)
  }

  private expandLayer(signerLayer: Map<number, ISignerScore>, avatarLayer: Map<number, IAvatarScore>): LayerMap {

    const result: LayerMap = new Map()
    result.set(AVATAR_TRUST_KIND, new Map())
    result.set(TRUST_STATEMENT_KIND, new Map())

    const expandNode = (nodeIndex: number, result: LayerMap): void => {
      const node = this.graph!.nodesList[nodeIndex]
      if (!node) return // If the node is not found, return, should never happen

      for (const { kind, indexes } of this.trustContexts) { // Only trust 37909 and avatar trust 37910 edges are considered
        const layer = result.get(kind)!
        const contexts = indexes.filter((index) => node.outbound.has(index))
        // The most specific valid statement about a peer counts, and only that one.
        // Edges of one peer follow each other, so one bucket needs no set.
        const heard = contexts.length > 1 ? new Set<number>() : undefined
        let last = -1
        for (const [peerIndex, edgeIndex] of node.getOut(contexts)) {
          if (heard ? heard.has(peerIndex) : peerIndex === last) continue
          const edge = this.graph!.edgesList[edgeIndex]!
          if (!isValidAt(edge, this.time)) continue // If the edge is not valid at the given time, continue
          if (!this.allowsScope(edge)) continue
          if (heard) heard.add(peerIndex)
          else last = peerIndex

          const score = layer.get(peerIndex) ?? this.scoreMap.getOrCreate({ kind, nodeIndex: peerIndex, degree: this.degree, keepEdges: this.isPath }) as ITrustScore
          if (score.degree < this.degree) continue // If the score's degree is less than the current degree, continue next edge

          score.addVote(edge)
          if (!score.incomingEdges) score.add(edge) // Add the edge to the score if it is not already added and is not a self-loop

          layer.set(peerIndex, score)
        }
      }
    }

    const expandAvatars = (layer: Map<number, IAvatarScore>, result: LayerMap): void => {
      for (const score of layer.values()) {
        if (!score.signerScore) continue // Avatar cannot issue trust or distrust without a signer
        if (score.visited || score.signerScore.expanded) continue // A signer refused by its own statements can still be reached here

        expandNode(score.signerLink!.pIndex, result)

        score.visited = true
        score.signerScore.visited = true
        score.signerScore.expanded = true
      }
    }

    const expandSigners = (layer: Map<number, ITrustScore>, result: LayerMap): void => {
      for (const [nodeIndex, score] of layer.entries()) {
        if (score.visited) continue // If the score has been visited, continue next node

        expandNode(nodeIndex, result)

        score.visited = true
        score.expanded = true
      }
    }

    // Expand the avatars first
    expandAvatars(avatarLayer, result)

    // Expand the signers second
    expandSigners(signerLayer, result)

    return result
  }

  /**
   * Scores for every known subject. Ends the walk.
   * Path format backtracks each subject that was found.
   */
  result(): Score[] {
    this.finished = true
    this.restoreNeutralOnly()
    this.readPersonCircles()
    this.resolveSubjectAvatars()

    if (!this.isPath || !this.started || !this.graph) {
      // The walk keeps edge indexes so the same edge is not counted twice.
      // A default result does not list them. Path and statements do.
      if (!this.includeStatements) {
        for (const subject of this.subjects) subject.edges = undefined
      }
      const scores = [] as Score[]
      for (const subject of this.subjects) {
        subject.connected = subject.count > 0
        if (subject.count === 0) subject.degree = 0
        scores.push(subject as Score)
      }
      return scores
    }

    return this.generatePathScores()
  }

  /**
   * Name the npub of each avatar subject from the strongest evidence this walk
   * recorded, even when `follow` would not hop through it. Subjects are
   * terminal, so this is the one place they resolve. This only names the npub.
   * Statements about it are read under `follow`, in `answerPerson`.
   */
  private resolveSubjectAvatars(): void {
    const bindings = this.bindings
    if (!bindings) return
    for (const subject of this.subjects) {
      if (!(subject instanceof AvatarScore) || subject.signerLink) continue
      subject.signerLink = bindings.findSigner(subject.subjectIndex)
    }
  }

  /** A later degree resets the score. Keep the first Neutral-only pass. */
  private holdNeutral(subject: IScore): void {
    if (this.neutralHold.has(subject)) return
    if (subject.count !== 0 || !isHeldTrustScore(subject) || subject.neutral === 0) return
    this.neutralHold.set(subject, {
      neutral: subject.neutral,
      edges: subject.edges ? new Set(subject.edges) : undefined,
    })
  }

  /** Put that Neutral back when the walk never scored trust or distrust. */
  private restoreNeutralOnly(): void {
    for (const subject of this.subjects) {
      if (subject.count > 0 || !isHeldTrustScore(subject)) continue
      const held = this.neutralHold.get(subject)
      if (!held) continue
      subject.neutral = held.neutral
      subject.edges = held.edges
    }
  }

  /**
   * Place each found subject onto the hop map and walk predecessors.
   * Unfound subjects stay as their own score, same as a miss on one subject.
   */
  private generatePathScores(): Score[] {
    const pathScores = new IndexScoreMap()
    for (const subject of this.subjects) {
      subject.connected = subject.count > 0
      if (subject.count === 0 || subject.subjectIndex === undefined) {
        if (subject.count === 0) subject.degree = 0
        if (subject.subjectIndex === undefined) continue // If the subject index is undefined, continue, should never happen
        pathScores.set(pathScores.getScoreIndex(subject.subjectIndex, this.scoreKind), subject)
        continue
      }

      // The subject score is kept off the hop map during the walk. Path
      // backtrack starts from that score, then follows hop predecessors.
      const slot = this.scoreMap.getScoreIndex(subject.subjectIndex, this.scoreKind)
      this.scoreMap.set(slot, subject)
      this.backtrack(subject.subjectIndex, this.scoreKind, pathScores, subject.subjectIndex)
    }
    return [...pathScores.values()] as Score[]
  }

  /**
   * Walk predecessors of one score. Stops at the observer, when the score has
   * no edges, or when the score was already recorded for an earlier subject.
   * A signer the walk reached through an avatar has that avatar as its
   * predecessor: the trust edges point at the avatar, not at the signer.
   */
  private backtrack(
    nodeIndex: number,
    kind: number,
    pathScores: IndexScoreMap,
    originIndex: number,
  ): void {

    if (pathScores.peek(nodeIndex, kind)) return // Path back to the observer is already recorded

    const score = this.scoreMap.peek(nodeIndex, kind)
    if (!score) return // If the score is not found, return, should never happen
    // A later subject shares this hop score. The first path records it without that label.
    if (nodeIndex !== originIndex) score.subject = undefined
    pathScores.set(pathScores.getScoreIndex(nodeIndex, kind), score)

    if (nodeIndex === this.observerIndex) return
    if (score instanceof SignerScore && score.avatars) {
      for (const link of score.avatars) {
        const avatar = this.scoreMap.peek(link.iIndex, AVATAR_TRUST_KIND)
        if (!(avatar instanceof AvatarScore)) continue
        // Met later than its signer, not trusted enough, or trusted only through the key
        if (!avatar.leads || avatar.trust === 0) continue
        this.backtrack(link.iIndex, AVATAR_TRUST_KIND, pathScores, originIndex)
      }
    }
    if (!score.edges || score.edges.size === 0) return

    for (const edgeIndex of score.edges) {
      const edge = this.graph!.edgesList[edgeIndex]
      if (!edge) continue // If the edge is not found, continue, should never happen

      const authorNodeIndex = this.graph!.nodesIndex.get(edge.pubkey.toLowerCase())
      if (authorNodeIndex === undefined) continue
      this.backtrack(authorNodeIndex, TRUST_STATEMENT_KIND, pathScores, originIndex)
    }
  }

  /** Undefined scopes skip the check. `edge.s` is the stored `s` value. */
  private allowsScope(edge: IEdge): boolean {
    if (this.scopes === undefined) return true
    if (edge.s) return this.scopes.includes(edge.s)
    return false
  }

  private buildIncomingEdges(
    subjectNode: Node,
    graph: Graph,
    scoreKind: number,
    time: number,
    contextIndexes: number[],
    subjectId = subjectNode.id,
  ): Map<number, IEdge> {
    const subjectIncomingEdges = new Map<number, IEdge>()
    for (const ctxIdx of contextIndexes) {
      const inMap = subjectNode.inbound.get(ctxIdx)
      if (!inMap) continue
      for (const [aIndex, edgeIndexes] of inMap.entries()) {
        if (subjectIncomingEdges.has(aIndex)) continue
        for (const edgeIndex of edgeIndexes) {
          const edge = graph.edgesList[edgeIndex]
          if (!edge || edge.kind !== scoreKind || !isValidAt(edge, time)) continue
          if (!this.allowsScope(edge)) continue
          // The user's own X accounts share one node. Each keeps its own statements.
          if (scoreKind !== TRUST_STATEMENT_KIND && edge.i.toLowerCase() !== subjectId) continue
          subjectIncomingEdges.set(aIndex, edge)
          break
        }
      }
    }
    return subjectIncomingEdges
  }

  /**
   * Rows that vote for this avatar in the walk that just finished.
   * Empty when that walk recorded nothing for it, or the pair is verified.
   */
  claimsFor(subjectId: string): Link[] {
    const graph = this.graph
    const bindings = this.bindings
    if (!graph || !bindings) return []
    const index = graph.nodesIndex.get(subjectId.toLowerCase())
    if (index === undefined) return []
    return bindings.claims(index)
  }

  /** The npub this walk goes to for the avatar, under the user's `follow` setting. */
  followedSigner(subjectId: string): string | undefined {
    const graph = this.graph
    const index = graph?.nodesIndex.get(subjectId.toLowerCase())
    if (!graph || !this.bindings || index === undefined) return undefined
    const link = this.bindings.signerFor(index, this.follow)
    return link ? graph.nodesList[link.pIndex]?.id : undefined
  }

  /** Every pair this walk recorded for the avatar, voting or not. */
  recordedClaims(subjectId: string): Link[] {
    const graph = this.graph
    const bindings = this.bindings
    if (!graph || !bindings) return []
    const index = graph.nodesIndex.get(subjectId.toLowerCase())
    if (index === undefined) return []
    return bindings.recorded(index)
  }

  /** Avatars whose resolution in this walk is this signer. */
  recordedAvatars(signerId: string): Link[] {
    const graph = this.graph
    const bindings = this.bindings
    if (!graph || !bindings) return []
    const index = graph.nodesIndex.get(signerId.toLowerCase())
    if (index === undefined) return []
    return bindings.recordedAvatars(index)
  }
}

/** The signer is the npub of this avatar, so its word about it is its own. */
function speaksFor(signer: ISignerScore, avatarIndex: number): boolean {
  for (const link of signer.avatars ?? []) {
    if (link.iIndex === avatarIndex) return true
  }
  return false
}

/** Signer and avatar scores both keep a Neutral-only pass. Ratings do not. */
function isHeldTrustScore(score: IScore): score is SignerScore | AvatarScore {
  return score instanceof SignerScore || score instanceof AvatarScore
}

const bindingResolver = new BindingResolver()
export default bindingResolver
export { BindingResolver as StepResolver }
