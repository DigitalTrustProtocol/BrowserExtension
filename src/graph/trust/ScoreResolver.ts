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
  SignerScore,
  type IScore,
  type ISignerScore,
  type Score,
} from './Score'

import { TRUST_STATEMENT_KIND } from '../../lib/nostr/kind-32009'
import { meetsFollowTrustGreen } from '../../shared/trust-score'
import { FOLLOW_TRUST_GREEN_DEFAULT } from '../../shared/wot-follow-trust-threshold'
import { WOT_MAX_DEGREE_HARD_CAP } from '../../shared/wot-max-degree'
import { Node } from './Node'
import { Bindings } from './Bindings'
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
    return this.result()
  }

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
    this.degreeLength = 0
    this.queue = []
    this.degreeQueue = new Map()
    this.subjects = []
    this.subjectsToProcess = []
    this.neutralHold = new Map()
    this.scoreMap = new IndexScoreMap()
    this.graph = undefined
    this.options = options
    this.scopes = options.scopes
    this.isPath = options.format === 'path'
    this.includeStatements = this.isPath || options.format === 'statements'
    this.followTrustThreshold = this.options.followTrustThreshold ?? FOLLOW_TRUST_GREEN_DEFAULT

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
    const observerSignerScore = this.scoreMap.ensure(
      TRUST_STATEMENT_KIND,
      this.observerIndex,
      0,
      this.isPath,
    ) // Initialize the observer signer score
    observerSignerScore.visited = true

    this.maxDepth = Math.min(options.maxDepth ?? MAX_DEPTH, MAX_DEPTH)
    this.trustContextIndexes = graph.getAllContextIndexes(options.trustContext ?? '', [TRUST_STATEMENT_KIND, AVATAR_TRUST_KIND])
    const scoreContextIndexes = graph.getContextIndexes(options.scoreContext ?? '', this.scoreKind) // in the future, it should graph.getContextIndexes(context, scoreKind)

    for (const rawSubjectId of subjectIds) {
      const subjectId = rawSubjectId.toLowerCase().trim()

      const subjectNode = graph.getNode(subjectId)
      if (!subjectNode) continue

      // Keep the result off the hop map. A person subject is also a traversal
      // node; sharing that SignerScore would reset or double-count it.
      const subjectScore = this.scoreMap.getOrCreate({kind: this.scoreKind, nodeIndex: subjectNode.index, degree: 0, keepEdges: this.includeStatements}) as ISignerScore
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

    this.queue = [this.observerIndex]
    if (options.timeStop) options.timeStop.truncated = undefined
    this.started = true
    return true
  }

  /**
   * Run one degree of the search.
   * Returns false when the walk cannot take another step.
   */
  next(layer: LayerMap): boolean {
    if (!this.started || this.finished) return false
    if (
      this.queue.length <= this.nodeCounter ||
      this.degree >= this.maxDepth ||
      this.subjectsToProcess.length === 0
    ) {
      this.finished = true
      return false
    }
    if (!this.openDegree()) {
      this.finished = true
      return false
    }

    this.loadBindings(layer)
    this.bindAvatars(layer)
    this.meetsThreshold(layer) // Filter out scores that do not meet the threshold
    
    this.matchSubjects(layer)

    if (this.releaseFoundSubjects()) {
      this.finished = true
      return true
    }

    layer = this.expandFrontier(layer)
    return true // Not finished, continue the walk
  }

  /** Deadline, then open this degree and clear evidence found on earlier hops. */
  private openDegree(): boolean {
    this.degreeStarts += 1
    if (this.options.deadline !== undefined && this.degreeStarts > this.options.deadline) {
      if (this.options.timeStop) this.options.timeStop.truncated = 'time'
      return false
    }
    this.degreeLength = this.queue.length
    this.degree++

    for (const subject of this.subjectsToProcess) {
      this.holdNeutral(subject)
      subject.reset()
    }
    return true
  }

  /** Check all the incoming edges of each subject against nodes in the queue. */
  private matchSubjects(layer: LayerMap): void {
    const avatarLayer = layer.get(AVATAR_TRUST_KIND) ?? new Map()
    const signerLayer = layer.get(TRUST_STATEMENT_KIND) ?? new Map()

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

    for(let [nodeIndex, score] of avatarLayer.entries()) {
      matchSubject(score as IAvatarScore)
    }

    for(let [nodeIndex, score] of signerLayer.entries()) {
      matchSubject(score as ISignerScore)
    }
  }

  /** Drop subjects that received evidence this degree. Returns true when none remain. */
  private releaseFoundSubjects(): boolean {
    this.subjectsToProcess = this.subjectsToProcess.filter((subject) => subject.count === 0)
    return this.subjectsToProcess.length === 0
  }

  private meetsThreshold(layer: LayerMap): void {
    const avatarLayer = layer.get(AVATAR_TRUST_KIND)
    if (avatarLayer) {
      for(let [nodeIndex, score] of avatarLayer?.entries() ?? []) {
        if (!this.meetsThreshold(score as IAvatarScore)) avatarLayer.delete(nodeIndex)
      }
    }

    const signerLayer = layer.get(TRUST_STATEMENT_KIND)
    if (signerLayer) {
      for(let [nodeIndex, score] of signerLayer?.entries() ?? []) {
        
        if (!score.meetsThreshold(this.followTrustThreshold)) signerLayer.delete(nodeIndex)
      }
    }
  }

  
  // Load bindings for the given layer
  private loadBindings(layer: LayerMap): void {
    if (!this.bindings) return

    const avatarLayer = layer.get(TRUST_STATEMENT_KIND)
    
    for(let [nodeIndex, score] of avatarLayer?.entries() ?? []) {
      if (!(score as IAvatarScore).signerLink) continue // Avatar cannot issue trust or distrust without a signer 
      nodeIndex = (score as IAvatarScore).signerLink!.pIndex
      this.bindings.addNode(nodeIndex, this.degree)
    }

    const signerLayer = layer.get(TRUST_STATEMENT_KIND)
    
    for(let [nodeIndex, score] of signerLayer?.entries() ?? []) {
      this.bindings.addNode(nodeIndex, this.degree)
    }
  }


  // Bind avatars sideways to signers. Returns a set of signer indexes that are not bound to any avatars.
  private bindAvatars(layer: LayerMap) : void {
    if (!this.bindings) return undefined

    const avatarLayer = layer.get(AVATAR_TRUST_KIND)
    if (!avatarLayer) return

    for(let [nodeIndex, score] of avatarLayer.entries()) {

      let avatarScore = score as IAvatarScore
      if (avatarScore.signerLink) continue // If the avatar score already has a signer link, continue next node


      let signerLink = this.bindings.findSigner(nodeIndex)
      if (!signerLink) continue // If the signer link is not found, continue next node
      let signerScore = this.scoreMap.getSigner(signerLink.pIndex)! as ISignerScore
      if (!signerScore) continue // If the signer score is not found, continue next node
      if (signerScore.degree && signerScore.degree < this.degree) continue // If the signer score's degree is less than the current degree, continue next node

      avatarScore.signerLink = signerLink
      avatarScore.signerScore = signerScore
    }
  }

  

  /** Breadth-first expansion of the frontier opened for this degree. */
  private expandFrontier(layer: LayerMap): LayerMap {

    let result = new Map()
    result.set(AVATAR_TRUST_KIND, new Map())
    result.set(TRUST_STATEMENT_KIND, new Map())

    const expandLayer = (layer: Map<number, ITrustScore>, result: Map<number, ITrustScore>): void => {
      for(const [nodeIndex, subjectScore] of layer.entries()) {

        const node = this.graph!.nodesList[nodeIndex]
        if (!node) continue // If the node is not found, continue, should never happen

        // Check all the outgoing edges of the node against the subject
        for (let [peerIndex, edgeIndex] of node.getOut(this.trustContextIndexes)) { // Only trust 32009 and avatar trust 32010 edges are considered

          const edge =  this.graph!.edgesList[edgeIndex]!
          if (!isValidAt(edge, this.time)) continue // If the edge is not valid at the given time, continue
          if (!this.allowsScope(edge)) continue

          let score = result.get(peerIndex) ?? this.scoreMap.getOrCreate({kind: edge.kind, nodeIndex: peerIndex, degree: this.degree, keepEdges: this.isPath}) as ITrustScore

          if (edge.kind === AVATAR_TRUST_KIND) {
            const link = this.bindings?.findSigner(peerIndex)
            if (link) {
              let avatarScore = score as IAvatarScore;
              avatarScore.signerLink = link
              avatarScore.signerScore = this.scoreMap.getSigner(link.pIndex)! as ISignerScore
            }
          } 
          
          if (score.degree < this.degree) continue // If the score's degree is less than the current degree, continue next edge

          if (!score.add(edge)) continue

          // Only add the node to the queue if the edge value is 1
          if (trustEdgeValue(edge) !== 1) continue // If the edge value is not 1, continue next edge

          result.set(peerIndex, score)
        }
      }
    }

    const avatarLayer = layer.get(AVATAR_TRUST_KIND)
    if (avatarLayer) expandLayer(avatarLayer, result.get(AVATAR_TRUST_KIND)!)

    const trustLayer = layer.get(TRUST_STATEMENT_KIND)
    if (trustLayer) expandLayer(trustLayer, result.get(TRUST_STATEMENT_KIND)!)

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
      const scores = [] as Score[]
      for (const subject of this.subjects) {
        subject.connected = subject.count > 0
        if (subject.count === 0) subject.degree = 0
        scores.push(subject)
      }
      return scores
    }

    return this.generatePathScores()
  }

  /** A later degree resets the score. Keep the first Neutral-only pass. */
  private holdNeutral(subject: IScore): void {
    if (this.neutralHold.has(subject)) return
    if (subject.count !== 0 || !(subject instanceof SignerScore) || subject.neutral === 0) return
    this.neutralHold.set(subject, {
      neutral: subject.neutral,
      edges: subject.edges ? new Set(subject.edges) : undefined,
    })
  }

  /** Put that Neutral back when the walk never scored trust or distrust. */
  private restoreNeutralOnly(): void {
    for (const subject of this.subjects) {
      if (subject.count > 0 || !(subject instanceof SignerScore)) continue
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
      this.backtrack(subject.subjectIndex, this.scoreKind, pathScores)
    }
    return [...pathScores.values()]
  }

  /**
   * Walk predecessors of one score. Stops at the observer, when the score has
   * no edges, or when the score was already recorded for an earlier subject.
   */
  private backtrack(nodeIndex: number, kind: number, pathScores: IndexScoreMap): void {

    if (pathScores.peek(nodeIndex, kind)) return // Path back to the observer is already recorded

    const score = this.scoreMap.peek(nodeIndex, kind)
    if (!score) return // If the score is not found, return, should never happen
    pathScores.set(pathScores.getScoreIndex(nodeIndex, kind), score)

    if (nodeIndex === this.observerIndex) return
    if (!score.edges || score.edges.size === 0) return

    for (const edgeIndex of score.edges) {
      const edge = this.graph!.edgesList[edgeIndex]
      if (!edge) continue // If the edge is not found, continue, should never happen

      const authorNodeIndex = this.graph!.nodesIndex.get(edge.pubkey.toLowerCase())
      if (authorNodeIndex === undefined) continue
      this.backtrack(authorNodeIndex, TRUST_STATEMENT_KIND, pathScores)
    }
  }

  /** Undefined scopes skip the check. `edge.scope` is the stored `s` value. */
  private allowsScope(edge: IEdge): boolean {
    if (this.scopes === undefined) return true
    if (edge.scope) return this.scopes.includes(edge.scope)
    return false
  }

  private meetsThreshold(score: ISignerScore | IAvatarScore): boolean {
    let options = this.options
    if (this.observerIndex === score.subjectIndex) return true // Self is always trusted
    const threshold = options.followTrustThreshold ?? FOLLOW_TRUST_GREEN_DEFAULT
    return meetsFollowTrustGreen(score.trust, score.distrust, threshold)
  }

  private meetsThresholdAvatar(avatarScore: IAvatarScore, signerScore?: ISignerScore): boolean {
    if (this.observerIndex === avatarScore.subjectIndex) return true // Self is always trusted
    const threshold = this.options.followTrustThreshold ?? FOLLOW_TRUST_GREEN_DEFAULT
    signerScore = signerScore ?? this.scoreMap.getSigner(avatarScore.signerLink!.pIndex)!

    const trust = avatarScore.trust + signerScore.trust
    const distrust = avatarScore.distrust + signerScore.distrust
    return meetsFollowTrustGreen(trust, distrust, threshold)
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
}

const scoreResolver = new ScoreResolver()
export default scoreResolver
