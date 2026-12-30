import {
  DEFAULT_FOLLOW_TRUST_BAND,
  toneFromPercent,
  type FollowTrustBand,
  type FollowTrustTone,
} from './wot-follow-trust-threshold'

/** Mean of 0–100 claim scores. Empty → null. */
export function averageRatingScore(
  scores: readonly number[],
): number | null {
  if (scores.length === 0) return null
  const sum = scores.reduce((total, score) => total + score, 0)
  return sum / scores.length
}

/** One star is 20 points. */
const POINTS_PER_STAR = 20

/**
 * A rating as people give it: 0 to 5 stars, with one decimal when an average needs it.
 * Every place shows this, never the points of the event: next to a star "20" looks like
 * twenty ratings.
 */
export function formatRatingStars(score: number): string {
  const stars = Math.min(Math.max(score, 0), 100) / POINTS_PER_STAR
  return stars.toLocaleString(undefined, { maximumFractionDigits: 1 })
}

/** Same red / green knobs as user trust. No score stays gray. */
export function ratingScoreTone(
  score: number | null,
  band: FollowTrustBand = DEFAULT_FOLLOW_TRUST_BAND,
): FollowTrustTone {
  if (score === null) return 'neutral'
  return toneFromPercent(score, band)
}
