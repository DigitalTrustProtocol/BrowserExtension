/**
 * Hitting-degree counts from a resolver score. RatingScore has none of these.
 * AvatarScore getters already add the linked signer's trust and distrust.
 */

import { AvatarScore, SignerScore, type Score } from './trust/Score'

export function trustScoreCounts(score: Score): {
  trust: number
  distrust: number
  trustValue: number
  /** Hitting-degree Neutral edges. Not in `count` / percent. */
  neutral: number
} {
  if (score instanceof AvatarScore || score instanceof SignerScore) {
    return {
      trust: score.trust,
      distrust: score.distrust,
      trustValue: score.trustValue,
      neutral: score.neutral,
    }
  }
  return { trust: 0, distrust: 0, trustValue: 0, neutral: 0 }
}
