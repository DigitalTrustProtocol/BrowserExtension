/**
 * What the people you trust directly say about a subject you answered
 * yourself, and whether that is a reason to look again: docs/trust-warnings.md.
 * A plain comparison of statements. It is not a walk and never changes a score.
 */

import { trustScoreResolution } from '../shared/trust-score'
import type { FollowTrustBand } from '../shared/wot-follow-trust-threshold'
import { trustEdgeValue } from './trust/Edge'
import type { Graph } from './trust/Graph'
import type { TrustCircle } from './types'

/** People who must have come to disagree before it is a warning. */
export const CIRCLE_WARNING_MIN_NEW = 2

export function trustCircle(
  graph: Graph,
  edgeIndexes: Iterable<number>,
  own: { value: number; createdAt: number },
  band: FollowTrustBand,
): TrustCircle | undefined {
  if (own.value !== 1 && own.value !== -1) return undefined
  let trust = 0
  let distrust = 0
  let changed = 0
  for (const index of edgeIndexes) {
    const edge = graph.edgesList[index]
    const value = edge ? trustEdgeValue(edge) : undefined
    if (value !== 1 && value !== -1) continue // Neutral is no opinion
    if (value === 1) trust += 1
    else distrust += 1
    if (value !== own.value && edge!.created_at > own.createdAt) changed += 1
  }
  const agree = own.value === 1 ? trust : distrust
  const disagree = own.value === 1 ? distrust : trust
  return {
    trust,
    distrust,
    resolution: trustScoreResolution(trust, distrust, trust + distrust > 0, band),
    changed,
    warning: changed >= CIRCLE_WARNING_MIN_NEW && disagree > agree,
  }
}
