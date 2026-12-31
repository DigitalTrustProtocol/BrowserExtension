/**
 * What others said about one account or post, nearest first, whether the user
 * answered it or not. The score ends at the nearest answer, and after the user's
 * own answer that is the user's alone. This never changes a score. It is asked
 * for when a card or the panel opens, never for a whole timeline.
 */

import { RATING_STATEMENT_KIND } from '../lib/nostr/kind-37914'
import { shortNote } from '../shared/note-text'
import { isArtifactSubject } from './adapter'
import { prepareTrustQuery, trustResolveOptions } from './query'
import type { StepResolver } from './trust'
import { ratingEdgeScore, trustEdgeValue } from './trust/Edge'
import type { Graph } from './trust/Graph'
import type { OtherAnswer, OthersResult, TrustQuery } from './types'

export function executeOthersQuery(
  graph: Graph,
  resolver: StepResolver,
  query: TrustQuery,
  options: {
    limit: number
    /** Only those with a note that fits in a card. */
    notesOnly: boolean
  },
): OthersResult {
  const prepared = prepareTrustQuery(query, Math.floor(Date.now() / 1_000))
  const isPost = isArtifactSubject(query.subject)
  const walk = trustResolveOptions(graph, prepared, 'default')
  const { found, more } = resolver.nearestOthers(
    prepared.root,
    prepared.subjectId,
    isPost ? { ...walk, kind: RATING_STATEMENT_KIND as 37914 } : walk,
    options.limit,
    (edge) =>
      (isPost ? ratingEdgeScore(edge) : trustEdgeValue(edge)) !== undefined &&
      (!options.notesOnly || shortNote(edge.content) !== ''),
  )
  return {
    more,
    others: found.map(({ edge, distance }) => {
      const score = isPost ? ratingEdgeScore(edge) : undefined
      const value = isPost ? undefined : trustEdgeValue(edge)
      return {
        eventId: edge.id,
        author: edge.pubkey.toLowerCase(),
        distance,
        createdAt: edge.created_at,
        content: edge.content,
        labels: [...edge.l],
        ...(edge.labelHints ? { labelHints: { ...edge.labelHints } } : {}),
        ...(score !== undefined ? { score } : {}),
        ...(value !== undefined ? { value } : {}),
      } satisfies OtherAnswer
    }),
  }
}
