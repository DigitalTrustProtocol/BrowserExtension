/**
 * Maps StepResolver Score[] → Attention TrustQueryResult.
 */

import { graphSubjectId } from './adapter'
import { RATE_INFORMATION_CONTEXT } from '../shared/trust-context'
import { WOT_MAX_DEGREE_HARD_CAP } from '../shared/wot-max-degree'
import { WOT_BINDING_SIDEWAYS_DEFAULT } from '../shared/wot-binding-sideways'
import { normalizeBindingFollow, type BindingFollow } from '../shared/wot-binding-follow'
import { trustScoreResolution } from '../shared/trust-score'
import {
  clampFollowTrustRed,
  clampFollowTrustThreshold,
} from '../shared/wot-follow-trust-threshold'
import { cloneLabelHints, TRUST_STATEMENT_KIND } from '../lib/nostr/kind-37909'
import { AVATAR_TRUST_KIND } from '../lib/nostr/kind-37910'
import { trustEdgeValue } from './trust/Edge'
import {
  DEFAULT_RESOLVE_BOUNDS,
  normalizeResolveBounds,
} from './bounds'
import { EMPTY_PATH_VIEW, scoresToPathView } from './path-view'
import { trustCircle } from './circle'
import { trustScoreCounts } from './score-read'
import type { Graph } from './trust/Graph'
import type {
  IResolveStrategy,
  IResolveStrategyOptions,
} from './trust/IResolveStrategy'
import type { ScoreKind } from './trust/IResolveStrategy'
import { AvatarScore, SignerScore, type Score } from './trust/Score'
import {
  trustSubjectRole,
  type ResolvedStatement,
  type TrustQuery,
  type TrustQueryFormat,
  type TrustQueryResult,
  type TrustSubject,
} from './types'

export {
  DEFAULT_GRAPH_BOUNDS,
  DEFAULT_RESOLVE_BOUNDS,
  normalizeBounds,
  normalizeResolveBounds,
} from './bounds'

/**
 * How far one walk goes. `stopWhenFound: false` walks on to `maxDepth` after
 * the subject is found, so kind 37911 claims out to that depth are recorded.
 * Single queries only. A batch always stops at its hits.
 */
export type TrustWalkOptions = Pick<IResolveStrategyOptions, 'stopWhenFound'>

/** One evidence kind per subject. `i` edges are stored as avatar trust. */
function trustWalkKind(subject: TrustSubject): ScoreKind {
  switch (subject.type) {
    case 'i':
      return AVATAR_TRUST_KIND
    case 'p':
    case 'e':
      return TRUST_STATEMENT_KIND
    default: {
      const unreachable: never = subject
      return unreachable
    }
  }
}

function boundAvatarIds(
  graph: Graph,
  subject: TrustSubject,
  score?: Score,
): string[] | undefined {
  if (subject.type !== 'p') return undefined
  const signerId = subject.value.toLowerCase()
  const ids = new Set<string>(graph.identityAvatars.get(signerId))
  if (score instanceof SignerScore && score.avatars) {
    for (const link of score.avatars) {
      const id = graph.nodesList[link.iIndex]?.id
      if (id) ids.add(id)
    }
  }
  if (ids.size === 0) return undefined
  return [...ids].sort()
}

function resolvedSignerId(graph: Graph, score: Score): string | undefined {
  if (!(score instanceof AvatarScore) || !score.signerLink) return undefined
  const id = graph.nodesList[score.signerLink.pIndex]?.id
  return id || undefined
}

function emptyResult(
  graph: Graph,
  query: TrustQuery,
  graphVersion: number,
  now: number,
  followTrustThreshold: number,
  followTrustRed: number,
): TrustQueryResult {
  const boundAvatars = boundAvatarIds(graph, query.subject)
  return {
    subject: { ...query.subject },
    subjectRole: trustSubjectRole(query.subject),
    context: query.context ?? RATE_INFORMATION_CONTEXT,
    resolution: 'none',
    trust: 0,
    distrust: 0,
    trustValue: 0,
    degree: 0,
    connected: false,
    statements: [],
    paths: [],
    pathView: EMPTY_PATH_VIEW,
    sourceEventIds: [],
    computedAt: now,
    graphVersion,
    truncated: false,
    followTrustThreshold,
    followTrustRed,
    ...(boundAvatars ? { boundAvatars } : {}),
  }
}

function statementDistance(
  graph: Graph,
  scores: readonly Score[],
  author: string,
  root: string,
  subjectDegree: number,
): number {
  if (author.toLowerCase() === root) return 0
  const authorIndex = graph.nodesIndex.get(author.toLowerCase())
  if (authorIndex !== undefined) {
    const hop = scores.find((score) => score.subjectIndex === authorIndex)
    if (hop) return hop.degree
  }
  return Math.max(0, subjectDegree - 1)
}

function statementFromEdge(
  graph: Graph,
  scores: readonly Score[],
  edgeIndex: number,
  subject: TrustQuery['subject'],
  requestedContext: string,
  root: string,
  subjectDegree: number,
): ResolvedStatement | undefined {
  const edge = graph.edgesList[edgeIndex]
  if (!edge) return undefined
  const value = trustEdgeValue(edge)
  if (value === undefined) return undefined
  const labelHints = cloneLabelHints(edge.labelHints)
  const distance = statementDistance(
    graph,
    scores,
    edge.pubkey,
    root,
    subjectDegree,
  )
  return {
    eventId: edge.id,
    connectionKey: edge.addressKey,
    author: edge.pubkey,
    subject: { ...subject },
    context: edge.c,
    requestedContext,
    contextMatch:
      edge.c === requestedContext
        ? 'exact'
        : edge.c === ''
          ? 'general'
          : 'parent',
    value,
    createdAt: edge.created_at,
    ...(edge.x !== undefined ? { activeFrom: edge.x } : {}),
    ...(edge.y !== undefined ? { activeUntil: edge.y } : {}),
    ...(edge.content !== undefined && edge.content !== ''
      ? { content: edge.content }
      : {}),
    ...(edge.l.length > 0
      ? { labels: [...edge.l] }
      : {}),
    ...(labelHints !== undefined ? { labelHints } : {}),
    distance,
  }
}

interface PreparedTrustQuery {
  query: TrustQuery
  context: string
  now: number
  maxDepth: number
  root: string
  subjectId: string
  format: TrustQueryFormat
  followTrustThreshold: number
  followTrustRed: number
  bindingFollow: BindingFollow
}

export function prepareTrustQuery(
  query: TrustQuery,
  nowFallback: number,
): PreparedTrustQuery {
  const now = query.now ?? nowFallback
  if (!Number.isFinite(now)) {
    throw new RangeError('now must be finite')
  }
  const bounds = normalizeResolveBounds({
    ...DEFAULT_RESOLVE_BOUNDS,
    ...query.bounds,
  })
  const followTrustThreshold = clampFollowTrustThreshold(
    query.followTrustThreshold,
  )
  return {
    query,
    context: query.context ?? RATE_INFORMATION_CONTEXT,
    now,
    maxDepth: Math.min(bounds.maxDepth, WOT_MAX_DEGREE_HARD_CAP),
    root: query.rootPubkey.toLowerCase(),
    subjectId: graphSubjectId(query.subject),
    format: query.format ?? 'default',
    followTrustThreshold,
    followTrustRed: clampFollowTrustRed(
      query.followTrustRed,
      followTrustThreshold,
    ),
    bindingFollow: normalizeBindingFollow(query.bindingFollow),
  }
}

function trustWalkKey(prepared: PreparedTrustQuery): string {
  return [
    prepared.root,
    prepared.context,
    prepared.maxDepth,
    prepared.followTrustThreshold,
    prepared.bindingFollow,
    prepared.now,
    trustWalkKind(prepared.query.subject),
  ].join('|')
}

export function trustResolveOptions(
  graph: Graph,
  prepared: PreparedTrustQuery,
  format: 'path' | 'statements' | 'default',
  walk: TrustWalkOptions = {},
): IResolveStrategyOptions {
  return {
    graph,
    trustContext: RATE_INFORMATION_CONTEXT,
    scoreContext: prepared.context,
    maxDepth: prepared.maxDepth,
    format,
    followTrustThreshold: prepared.followTrustThreshold,
    now: prepared.now,
    kind: trustWalkKind(prepared.query.subject),
    bindings: {
      follow: prepared.bindingFollow,
      expand: { sideways: WOT_BINDING_SIDEWAYS_DEFAULT },
    },
    ...(walk.stopWhenFound === false ? { stopWhenFound: false } : {}),
    ...(format === 'statements' ? { circle: true } : {}),
  }
}

function trustResultFromScores(
  graph: Graph,
  prepared: PreparedTrustQuery,
  scores: readonly Score[],
  graphVersion: number,
): TrustQueryResult {
  if (scores.length === 0) {
    return emptyResult(
      graph,
      prepared.query,
      graphVersion,
      prepared.now,
      prepared.followTrustThreshold,
      prepared.followTrustRed,
    )
  }

  const subjectScore = scores.find((score) => score.subject === prepared.subjectId)
  if (!subjectScore) {
    return emptyResult(
      graph,
      prepared.query,
      graphVersion,
      prepared.now,
      prepared.followTrustThreshold,
      prepared.followTrustRed,
    )
  }

  const { trust, distrust, trustValue, neutral } = trustScoreCounts(subjectScore)
  const degree = subjectScore.degree
  const connected = subjectScore.connected || trust + distrust > 0
  const resolvedSigner = resolvedSignerId(graph, subjectScore)
  const boundAvatars = boundAvatarIds(graph, prepared.query.subject, subjectScore)
  const statements: ResolvedStatement[] = []
  const sourceEventIds: string[] = []

  if (subjectScore.edges) {
    for (const edgeIndex of subjectScore.edges) {
      const resolved = statementFromEdge(
        graph,
        scores,
        edgeIndex,
        prepared.query.subject,
        prepared.context,
        prepared.root,
        degree,
      )
      if (!resolved) continue
      statements.push(resolved)
      sourceEventIds.push(resolved.eventId)
    }
  }

  const own = statements.find(
    (statement) => statement.author.toLowerCase() === prepared.root,
  )
  const band = {
    red: prepared.followTrustRed,
    green: prepared.followTrustThreshold,
  }
  const circle =
    own && subjectScore.circle
      ? trustCircle(graph, subjectScore.circle, own, band)
      : undefined

  return {
    subject: { ...prepared.query.subject },
    subjectRole: trustSubjectRole(prepared.query.subject),
    context: prepared.context,
    resolution: trustScoreResolution(trust, distrust, connected, band),
    trust,
    distrust,
    ...(neutral > 0 ? { neutral } : {}),
    trustValue,
    degree,
    connected,
    ...(resolvedSigner ? { resolvedSigner } : {}),
    ...(boundAvatars ? { boundAvatars } : {}),
    ...(own !== undefined ? { direct: { ...own, distance: 0 } } : {}),
    ...(circle ? { circle } : {}),
    statements,
    paths: [],
    pathView:
      prepared.format === 'path'
        ? scoresToPathView(graph, scores)
        : EMPTY_PATH_VIEW,
    sourceEventIds: [...new Set(sourceEventIds)].sort(),
    computedAt: prepared.now,
    graphVersion,
    truncated: false,
    followTrustThreshold: prepared.followTrustThreshold,
    followTrustRed: prepared.followTrustRed,
  }
}

function resolveOneTrustQuery(
  graph: Graph,
  resolver: IResolveStrategy,
  prepared: PreparedTrustQuery,
  graphVersion: number,
  walk: TrustWalkOptions = {},
): TrustQueryResult {
  const scores = resolver.resolve(
    prepared.root,
    prepared.subjectId,
    trustResolveOptions(
      graph,
      prepared,
      prepared.format === 'path' ? 'path' : 'statements',
      walk,
    ),
  )
  return trustResultFromScores(graph, prepared, scores, graphVersion)
}

/**
 * resolveMulti omits unknown subjects. Return one slot per requested id, or
 * undefined when the score list cannot be lined up with that order.
 */
export function alignSubjectScores(
  subjectIds: readonly string[],
  scores: readonly Score[],
): Array<Score | undefined> | undefined {
  const aligned: Array<Score | undefined> = []
  let cursor = 0
  for (const subjectId of subjectIds) {
    const score = scores[cursor]
    if (score?.subject === subjectId) {
      aligned.push(score)
      cursor += 1
    } else {
      aligned.push(undefined)
    }
  }
  return cursor === scores.length ? aligned : undefined
}

/**
 * Runs the injected IResolveStrategy (StepResolver) and maps to TrustQueryResult.
 */
export function executeTrustQuery(
  graph: Graph,
  resolver: IResolveStrategy,
  query: TrustQuery,
  graphVersion: number,
  walk: TrustWalkOptions = {},
): TrustQueryResult {
  return resolveOneTrustQuery(
    graph,
    resolver,
    prepareTrustQuery(query, Math.floor(Date.now() / 1_000)),
    graphVersion,
    walk,
  )
}

/**
 * One walk from the asker on to `maxDepth` with these avatars as subjects.
 * Root, time, depth, and threshold come from `query`; its subject is not
 * walked. The resolver keeps the kind 37911 claims it recorded until its
 * next walk.
 */
export function walkAvatarSubjects(
  graph: Graph,
  resolver: IResolveStrategy,
  query: TrustQuery,
  avatarIds: string[],
): Score[] {
  const prepared = prepareTrustQuery(query, Math.floor(Date.now() / 1_000))
  return resolver.resolveMulti(prepared.root, avatarIds, {
    ...trustResolveOptions(graph, prepared, 'default', { stopWhenFound: false }),
    kind: AVATAR_TRUST_KIND,
  })
}

/**
 * One shared walk for subjects that use the same root, depth, threshold, and
 * time. Path format stays on resolve: a multi-subject path merges
 * predecessors and cannot be lined up per subject.
 */
export function executeTrustQueryBatch(
  graph: Graph,
  resolver: IResolveStrategy,
  queries: readonly TrustQuery[],
  graphVersion: number,
): TrustQueryResult[] {
  if (queries.length === 0) return []
  const nowFallback = Math.floor(Date.now() / 1_000)
  const prepared = queries.map((query) => prepareTrustQuery(query, nowFallback))
  const results = new Array<TrustQueryResult>(queries.length)
  const groups = new Map<string, number[]>()

  for (let index = 0; index < prepared.length; index++) {
    const item = prepared[index]!
    if (item.format === 'path') {
      results[index] = resolveOneTrustQuery(graph, resolver, item, graphVersion)
      continue
    }
    const key = trustWalkKey(item)
    const group = groups.get(key)
    if (group) group.push(index)
    else groups.set(key, [index])
  }

  for (const indexes of groups.values()) {
    if (indexes.length < 2) {
      const index = indexes[0]!
      results[index] = resolveOneTrustQuery(
        graph,
        resolver,
        prepared[index]!,
        graphVersion,
      )
      continue
    }
    const first = prepared[indexes[0]!]!
    const subjectIds = indexes.map((index) => prepared[index]!.subjectId)
    const scores = resolver.resolveMulti(
      first.root,
      subjectIds,
      trustResolveOptions(graph, first, 'statements'),
    )
    const aligned = alignSubjectScores(subjectIds, scores)
    if (!aligned) {
      for (const index of indexes) {
        results[index] = resolveOneTrustQuery(
          graph,
          resolver,
          prepared[index]!,
          graphVersion,
        )
      }
      continue
    }
    for (let slot = 0; slot < indexes.length; slot++) {
      const index = indexes[slot]!
      const score = aligned[slot]
      results[index] = trustResultFromScores(
        graph,
        prepared[index]!,
        score ? [score] : [],
        graphVersion,
      )
    }
  }

  return results
}
