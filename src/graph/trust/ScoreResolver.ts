/**
 * Trust walk. Returns Score[] (no ApiEnvelope). Default followTrustThreshold = 75.
 *
 * Iterator over the resolveMulti walk. `start` loads one observer and any
 * number of subjects. `next` runs one degree. `found` is set when any subject
 * has evidence. `result` reads the scores. For `format: 'path'`, each found
 * subject is backtracked until the observer, a score with no edges, or a
 * score already recorded.
 */

import { IEdge, isValidAt, trustEdgeValue } from './Edge'
import type { Graph } from './Graph'
import type { IResolveStrategy, IResolveStrategyOptions, ScoreKind } from './IResolveStrategy'
import {
  IAvatarScore,
  IndexScoreMap,
  ITrustScore,
  ScoreFactory,
  AvatarScore,
  SignerScore,
  type IScore,
  type ISignerScore,
  type Score,
} from './Score'

import { TRUST_STATEMENT_KIND } from '../../lib/nostr/kind-32009'
import { FOLLOW_TRUST_GREEN_DEFAULT } from '../../shared/wot-follow-trust-threshold'
import { WOT_MAX_DEGREE_HARD_CAP } from '../../shared/wot-max-degree'
import { Node } from './Node'
import { Bindings, type Link } from './Bindings'
import { AVATAR_TRUST_KIND } from '@lib/nostr'

const MAX_DEPTH = WOT_MAX_DEGREE_HARD_CAP

type LayerMap = Map<number, Map<number, ITrustScore>> // Kind, NodeIndex, Score

export class ScoreResolver implements IResolveStrategy {
  readonly name = 'graph'

  /** True once any subject has evidence. Stays set for the rest of the walk. */
  found = false
  /** Degrees already opened. */
  degree = 0
  /** Nodes already taken off the frontier. */
  nodeCounter = 0
  /** BFS frontier. Nodes before `nodeCounter` are expanded. */
  queue: number[] = []
  subjects: IScore[] = []
  /** Subjects still waiting for evidence. */
  subjectsToProcess: IScore[] = []

  private started = false
  private finished = false
  private options: IResolveStrategyOptions = {}
  private isPath = false
  private includeStatements = false
  private graph: Graph | undefined
  private time = 0
  private observerIndex = 0
  private scoreMap = new IndexScoreMap()
  private scoreKind: ScoreKind = TRUST_STATEMENT_KIND as ScoreKind
  private maxDepth = MAX_DEPTH
  private trustContextIndexes: number[] = []
  private degreeStarts = 0
  private degreeLength = 0
  /** Undefined means no scope filter. An empty list matches no scoped edge. */
  private scopes: readonly string[] | undefined
  /** Scores already emitted by the path backtrack. Shared across subjects. */
  private bindings: Bindings | undefined
  /** Nearest Neutral-only pass. Restored when no later degree scores trust or distrust. */
  private neutralHold = new Map<IScore, { neutral: number; edges?: Set<number> }>()
  private followTrustThreshold = FOLLOW_TRUST_GREEN_DEFAULT
  private layer: LayerMap = new Map()
  private avatarExpandSideways = 0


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
    this.options = options
    this.scopes = options.scopes
    this.isPath = options.format === 'path'
    this.includeStatements = this.isPath || options.format === 'statements' // Keep the edges for the path format by default for subjects, currently only used for subjects and is obsolete
    this.followTrustThreshold = this.options.followTrustThreshold ?? FOLLOW_TRUST_GREEN_DEFAULT
    this.layer = new Map()
    this.avatarExpandSideways = options.bindings?.expand?.sideways ?? 0

    const graph = options.graph as Graph | undefined
    if (!graph) return false // If the graph is not found, return an empty array, should never happen
    this.graph = graph
    this.bindings = new Bindings(this.graph)

    this.time = options.now ?? Math.floor(Date.now() / 1000)
    observerId = observerId.toLowerCase().trim()

    const observerNode = graph.getNode(observerId)
    if (!observerNode) return false

    this.observerIndex = observerNode.index
    this.scoreKind = options.kind ?? TRUST_STATEMENT_KIND as ScoreKind
    const observerSignerScore = this.scoreMap.getOrCreate(
      { kind: TRUST_STATEMENT_KIND, nodeIndex: this.observerIndex, degree: 0, keepEdges: this.isPath }
    ) as ISignerScore

    this.maxDepth = Math.min(options.maxDepth ?? MAX_DEPTH, MAX_DEPTH)
    this.trustContextIndexes = graph.getAllContextIndexes(options.trustContext ?? '', [TRUST_STATEMENT_KIND, AVATAR_TRUST_KIND])
    const scoreContextIndexes = graph.getContextIndexes(options.scoreContext ?? '', this.scoreKind) // in the future, it should graph.getContextIndexes(context, scoreKind)

    for (const rawSubjectId of subjectIds) {
      const subjectId = rawSubjectId.toLowerCase().trim()

      const subjectNode = graph.getNode(subjectId)
      if (!subjectNode) continue


      const subjectScore = this.scoreMap.getOrCreate({ kind: this.scoreKind, nodeIndex: subjectNode.index, degree: 0, keepEdges: this.includeStatements }) as ISignerScore
      subjectScore.keepEdges = true // Keep the edges for subjects by default, avoid double counting of delegated edges
      subjectScore.subject = subjectId

      const subjectIncomingEdges = this.buildIncomingEdges(
        subjectNode,
        graph,
        this.scoreKind,
        this.time,
        scoreContextIndexes,
      )
      subjectScore.incomingEdges = subjectIncomingEdges
      this.subjects.push(subjectScore)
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
   * Run one degree of the search.
   * Returns false when the walk cannot take another step.
   */
  next(): boolean {

    let layer = this.layer

    if (!this.openDegree(layer)) return false

    let signerLayer = layer.get(TRUST_STATEMENT_KIND) ?? new Map()
    const avatarLayer = layer.get(AVATAR_TRUST_KIND) ?? new Map()

    this.filterSigners(signerLayer) // Filter out scores that do not meet the threshold by setting the visited flag to true
    this.loadSignerBindings(signerLayer)

    // Iterate over the avatar layer and bind avatars to signers until no left over avatars can be bound
    this.avatarBinder(avatarLayer)

    // Match the subjects to the scores in the layer
    this.matchSubjects(signerLayer, avatarLayer)

    if (this.releaseFoundSubjects()) return true // We got a hit!

    this.layer = this.expandLayer(signerLayer, avatarLayer)

    return true // Not finished, continue the walk
  }

  /** Deadline, then open this degree and clear evidence found on earlier hops. */
  private openDegree(layer: LayerMap): boolean {
    if (!this.started || this.finished) return false

    this.nodeCounter += (layer.get(TRUST_STATEMENT_KIND)?.size ?? 0) + (layer.get(AVATAR_TRUST_KIND)?.size ?? 0)

    if (
      this.degree >= this.maxDepth ||
      this.subjectsToProcess.length === 0
    ) {
      return false
    }

    this.degreeStarts += 1
    if (this.options.deadline !== undefined && this.degreeStarts > this.options.deadline) {
      if (this.options.timeStop) this.options.timeStop.truncated = 'time'
      return false
    }

    this.degree++

    for (const subject of this.subjectsToProcess) {
      this.holdNeutral(subject)
      subject.reset()
    }
    return true
  }

  /** Check all the incoming edges of each subject against nodes in the queue. */
  private matchSubjects(signerLayer: Map<number, ISignerScore>, avatarLayer: Map<number, IAvatarScore>): void {

    const matchSubject = (score: ITrustScore): void => {
      for (const subject of this.subjectsToProcess) {
        if (score.subjectIndex === subject.subjectIndex) continue // Self-loops are not evidence
        const edge = subject.incomingEdges?.get(score.subjectIndex)
        if (!edge) continue // If the edge is not found connecting the current node to the subject, continue

        subject.add(edge) // Connection found, add the edge to the subject score
        subject.degree = this.degree
        if (subject.count > 0) this.found = true
      }
    }

    for (let [nodeIndex, score] of avatarLayer.entries()) {
      if (score.visited) continue // If the signer score has been visited, continue next node
      if (!score.signerScore) continue // If the score does not have a signer score, continue next node
      matchSubject(score.signerScore)
    }

    for (let [nodeIndex, score] of signerLayer.entries()) {
      if (score.visited) continue // If the score has been visited, continue next node
      matchSubject(score as ISignerScore)
    }
  }

  /** Drop subjects that received evidence this degree. Returns true when none remain. */
  private releaseFoundSubjects(): boolean {
    this.subjectsToProcess = this.subjectsToProcess.filter((subject) => subject.count === 0)
    return this.subjectsToProcess.length === 0
  }


  private avatarBinder(avatars: Map<number, IAvatarScore>): void {

    const bindAvatar = (nodeIndex: number, score: IAvatarScore): boolean => {
      let signerLink = this.bindings!.findSigner(nodeIndex)
      if (!signerLink) return false // If the signer link is not found, continue next node
      score.signerLink = signerLink
      score.signerScore = this.scoreMap.getOrCreate({ kind: TRUST_STATEMENT_KIND, nodeIndex: signerLink.pIndex, degree: score.degree, keepEdges: this.isPath }) as ISignerScore
      // The walk already resolved this avatar. Record it on the signer score.
      const bound = score.signerScore.avatars ?? new Set<Link>()
      bound.add(signerLink)
      score.signerScore.avatars = bound

      return true
    }

    const iteration = (arr: Array<IAvatarScore>): Array<IAvatarScore> => {
      let leftOver = []

      for (let score of arr) {
        let nodeIndex = score.subjectIndex

        if (!bindAvatar(nodeIndex, score)) {
          leftOver.push(score) // Still no signer. A later pass may bind it.
          continue
        }

        let validDegree = score.signerScore!.degree >= score.degree
        let meetsThreshold = score.meetsThreshold(this.followTrustThreshold)

        if (validDegree && meetsThreshold && score.delegated) {
          // The bound signer's own bindings may name another avatar still in this layer.
          this.bindings!.addNode(score.signerLink!.pIndex, this.degree)
        } else {
          score.visited = true // If the avatar score do not meet the threshold, mark it as visited
        }
      }

      return leftOver
    }

    let arr = Array.from(avatars.values()).filter((score) => !score.signerLink)
    let length = 0
    let sidewaysCount = 0
    // Continue binding avatars until no left over avatars are found or the length of the array is the same as the old length (no new avatars were bound)
    while (arr.length > 0 && arr.length !== length) {
      length = arr.length // Save old length
      arr = iteration(arr) // Bind avatars and return left over avatars
      sidewaysCount += 1
      if (sidewaysCount > this.avatarExpandSideways) break // If the sideways count is greater than the expand sideways count, break the loop
    }
  }

  private filterSigners(signers: Map<number, ISignerScore>): void {
    for (let score of signers.values()) {
      if (this.observerIndex === score.subjectIndex) continue // Self is always trusted
      if (score.meetsThreshold(this.followTrustThreshold) && score.delegated) continue // If the score meets the threshold, continue
      score.visited = true
    }
  }

  private loadSignerBindings(signers: Map<number, ISignerScore>): void {
    for (let [nodeIndex, score] of signers.entries()) {

      let pNode = this.graph!.nodesList[nodeIndex]
      if (!pNode) continue // If the node is not found, continue, should never happen
      for (const bindingIndex of pNode.bindings ?? []) {
        let e = this.graph!.bindingsList[bindingIndex]
        if (!e) continue // should never happen, but just in case

        let avatarIndex = this.graph!.nodesIndex.get(e.i)
        if (avatarIndex === undefined) continue // If the index is undefined, continue, should never happen
        let avatarScore = this.scoreMap.getOrCreate({ kind: AVATAR_TRUST_KIND, nodeIndex: avatarIndex, degree: this.degree, keepEdges: this.isPath }) as IAvatarScore
        if (avatarScore.visited) continue // If the score has been visited, continue next node

        let signerIndex = this.graph!.nodesIndex.get(e.p!)
        if (signerIndex === undefined) continue // If the index is undefined, continue, should never happen

        let binding = avatarScore.bindings.add(avatarIndex, signerIndex, nodeIndex, this.degree)
        if (!binding) continue // If the binding is not found, continue, should never happen
        score.bindings.addBinding(binding)
      }
      if (score.visited) continue // If the score has been visited, continue next node
      this.bindings!.addNode(nodeIndex, this.degree)
    }
  }

  private expandLayer(signerLayer: Map<number, ISignerScore>, avatarLayer: Map<number, IAvatarScore>): LayerMap {

    let result = new Map()
    result.set(AVATAR_TRUST_KIND, new Map())
    result.set(TRUST_STATEMENT_KIND, new Map())

    const expandNode = (nodeIndex: number, result: LayerMap): void => {
      const node = this.graph!.nodesList[nodeIndex]
      if (!node) return // If the node is not found, return, should never happen

      for (let [peerIndex, edgeIndex] of node.getOut(this.trustContextIndexes)) { // Only trust 32009 and avatar trust 32010 edges are considered
        const edge = this.graph!.edgesList[edgeIndex]!
        if (!isValidAt(edge, this.time)) continue // If the edge is not valid at the given time, continue
        if (!this.allowsScope(edge)) continue

        let resultKind = result.get(edge.kind === AVATAR_TRUST_KIND ? AVATAR_TRUST_KIND : TRUST_STATEMENT_KIND)
        if (!resultKind) continue // If the result kind is not found, continue

        let score = resultKind.get(peerIndex) ?? this.scoreMap.getOrCreate({ kind: edge.kind, nodeIndex: peerIndex, degree: this.degree, keepEdges: this.isPath }) as ITrustScore
        if (score.degree < this.degree) continue // If the score's degree is less than the current degree, continue next edge

        if (!score.incomingEdges) score.add(edge) // Add the edge to the score if it is not already added and is not a self-loop

        resultKind.set(peerIndex, score)
      }
    }

    const expandAvatars = (layer: Map<number, IAvatarScore>, result: LayerMap): void => {
      for (let [nodeIndex, score] of layer.entries()) {
        if (!score.bindings.top) continue // Avatar cannot issue trust or distrust without a signer 
        let signerIndex = score.bindings.top!.pIndex
        if (signerIndex === undefined) continue // If the signer index is undefined, continue, should never happen
        let signerScore = this.scoreMap.getOrCreate({ kind: TRUST_STATEMENT_KIND, nodeIndex: signerIndex, degree: this.degree, keepEdges: this.isPath }) as ISignerScore
        if (score.visited || signerScore.visited) continue // If the score has been visited, continue next node

        nodeIndex = (score as IAvatarScore).signerLink!.pIndex
        expandNode(nodeIndex, result)

        score.visited = true
        signerScore.visited = true
      }
    }

    const expandSigners = (layer: Map<number, ITrustScore>, result: LayerMap): void => {
      for (let [nodeIndex, score] of layer.entries()) {
        if (score.visited) continue // If the score has been visited, continue next node

        expandNode(nodeIndex, result)

        score.visited = true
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
          subjectIncomingEdges.set(aIndex, edge)
          break
        }
      }
    }
    return subjectIncomingEdges
  }

  /**
   * Claims the walk that just finished stored for this avatar.
   * Empty when that walk did not visit the avatar, or the pair is verified.
   */
  claimsFor(subjectId: string): Link[] {
    const graph = this.graph
    const bindings = this.bindings
    if (!graph || !bindings) return []
    const index = graph.nodesIndex.get(subjectId.toLowerCase())
    if (index === undefined) return []
    return bindings.claims(index)
  }

  /** Trusted-network pairs for this avatar, including a verified identity link. */
  recordedClaims(subjectId: string): Link[] {
    const graph = this.graph
    const bindings = this.bindings
    if (!graph || !bindings) return []
    const index = graph.nodesIndex.get(subjectId.toLowerCase())
    if (index === undefined) return []
    return bindings.recorded(index)
  }

  /** Avatars in the trusted network bound to this signer. */
  recordedAvatars(signerId: string): Link[] {
    const graph = this.graph
    const bindings = this.bindings
    if (!graph || !bindings) return []
    const index = graph.nodesIndex.get(signerId.toLowerCase())
    if (index === undefined) return []
    return bindings.recordedAvatars(index)
  }
}

/** Signer and avatar scores both keep a Neutral-only pass. Ratings do not. */
function isHeldTrustScore(score: IScore): score is SignerScore | AvatarScore {
  return score instanceof SignerScore || score instanceof AvatarScore
}

const scoreResolver = new ScoreResolver()
export default scoreResolver
export { ScoreResolver as StepResolver }
