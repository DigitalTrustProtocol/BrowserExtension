import type { RatingQueryResult } from '../graph'
import type { TrustTone } from './types'
import { formatRatingStars, ratingScoreTone } from '../shared/rating-score'
import {
  DEFAULT_FOLLOW_TRUST_BAND,
  type FollowTrustBand,
} from '../shared/wot-follow-trust-threshold'

/** Discrete fill of a star. */
export type StarFill = 'none' | 'half' | 'full'

/**
 * The one star beside the number. It says that there is a rating; the number says how
 * many stars, so half a star here would only contradict it. No star at all is a rating
 * too (Spam): the number `0` beside an empty one.
 */
export function starFillFromAverage(score: number | null): StarFill {
  return score === null || score <= 0 ? 'none' : 'full'
}

/**
 * Fill for star `index` (0–4) in the 5-star row.
 * 20 points per star; leftover `50` scores still paint as 2½.
 */
export function starRowFill(score: number | undefined, index: number): StarFill {
  if (score === undefined || score <= 0) return 'none'
  const remainder = score / 20 - index
  if (remainder >= 1) return 'full'
  if (remainder >= 0.5) return 'half'
  return 'none'
}

/**
 * Same red / green knobs as user trust. No score stays gray (neutral).
 */
export function toneForRatingScore(
  score: number | null,
  band: FollowTrustBand = DEFAULT_FOLLOW_TRUST_BAND,
): TrustTone {
  return ratingScoreTone(score, band)
}

/** Compact rating snapshot for the post star. */
export interface RatingSummary {
  averageScore: number | null
  ownScore?: number
  claimCount: number
  labels: string[]
  tone: TrustTone
}

export function summarizeRating(result: RatingQueryResult): RatingSummary {
  const labels: string[] = []
  const seen = new Set<string>()
  for (const claim of result.claims) {
    for (const label of claim.labels) {
      if (seen.has(label)) continue
      seen.add(label)
      labels.push(label)
    }
  }
  return {
    averageScore: result.averageScore,
    ...(result.own !== undefined ? { ownScore: result.own.score } : {}),
    claimCount: result.claimCount,
    labels,
    tone: toneForRatingScore(result.averageScore, {
      red: result.followTrustRed,
      green: result.followTrustThreshold,
    }),
  }
}

export function formatRatingScore(summary: RatingSummary): string | undefined {
  if (summary.averageScore === null) return undefined
  return formatRatingStars(summary.averageScore)
}
