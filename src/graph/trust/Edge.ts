/**
 * Vendored from DigitalTrustProtocol/Trust (src/lib/trust/graph/Edge.ts).
 * Attention: the heap edge is the `nEvents` row. Validity is a module function.
 */

import type { ITrustEvent, SubjectType } from './types'
import { TRUST_STATEMENT_KIND } from '../../lib/nostr/kind-32009'

export type IEdge = ITrustEvent

export function isValidAt(
  edge: IEdge,
  now = Math.floor(Date.now() / 1000),
): boolean {
  if (edge.x !== undefined && now < edge.x) return false
  if (edge.y !== undefined && now > edge.y) return false
  return true
}

/** Active trust value. An empty `v` is a Delete and has no value. */
export function trustEdgeValue(edge: IEdge): -1 | 0 | 1 | undefined {
  switch (edge.v) {
    case '1':
      return 1
    case '0':
      return 0
    case '-1':
      return -1
    default:
      return undefined
  }
}

/** Active kind 32014 score. An empty `score` is a Delete; `"0"` is a rating. */
export function ratingEdgeScore(edge: IEdge): number | undefined {
  return edge.score === '' ? undefined : Number(edge.score)
}

/** True when this row is an active statement rather than a Delete. */
export function isActiveStatement(edge: IEdge): boolean {
  return edge.v !== '' || edge.score !== ''
}

/** Subject column: `p` on kind 32009, `i` on kinds 32010 and 32014. */
export function edgeSubject(
  edge: Pick<IEdge, 'kind' | 'p' | 'i'>,
): { id: string; type: SubjectType } | undefined {
  if (edge.kind === TRUST_STATEMENT_KIND) {
    return edge.p ? { id: edge.p, type: 'p' } : undefined
  }
  return edge.i ? { id: edge.i, type: 'i' } : undefined
}
