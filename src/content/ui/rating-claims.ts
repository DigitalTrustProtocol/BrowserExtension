import { t } from '../i18n'

/**
 * Quick 37914 labels for the post star popover.
 * Each shortcut maps onto a whole-star score so the tap is obvious.
 * Protocol `l` values stay lowercase; display names are translated.
 */
export type RatingClaimPolarity = 'good' | 'bad'

export type RatingQuickClaimId =
  | 'insightful'
  | 'genuine'
  | 'funny'
  | 'ai-slop'
  | 'misleading'
  | 'spam'

export interface RatingQuickClaim {
  id: RatingQuickClaimId
  /** Wire `score` tag; always `stars * 20`. */
  score: '100' | '80' | '60' | '40' | '20' | '0'
  stars: 5 | 4 | 3 | 2 | 1 | 0
  polarity: RatingClaimPolarity
}

export const RATING_QUICK_CLAIMS: readonly RatingQuickClaim[] = [
  { id: 'insightful', score: '100', stars: 5, polarity: 'good' },
  { id: 'genuine', score: '80', stars: 4, polarity: 'good' },
  { id: 'funny', score: '60', stars: 3, polarity: 'good' },
  { id: 'ai-slop', score: '40', stars: 2, polarity: 'bad' },
  { id: 'misleading', score: '20', stars: 1, polarity: 'bad' },
  { id: 'spam', score: '0', stars: 0, polarity: 'bad' },
]

/**
 * The labels that still fit these stars: no bad one from 3 stars, no good one up to 2.
 * Attention does not know what the labels of other apps say, so those stay.
 */
export function labelsForScore(
  labels: readonly string[] | undefined,
  score: number,
): string[] {
  return (labels ?? []).filter((label) => {
    const claim = RATING_QUICK_CLAIMS.find(({ id }) => id === label)
    if (!claim) return true
    return claim.polarity === 'bad' ? score < 60 : score > 40
  })
}

export function claimsForPolarity(
  polarity: RatingClaimPolarity,
): RatingQuickClaim[] {
  return RATING_QUICK_CLAIMS.filter((claim) => claim.polarity === polarity)
}

/** The word for a label. Undefined for a label of another app. */
export function quickLabelText(label: string): string | undefined {
  const id = RATING_QUICK_CLAIMS.find((claim) => claim.id === label)?.id
  switch (id) {
    case 'insightful':
      return t('content.rating.labelInsightful')
    case 'genuine':
      return t('content.rating.labelGenuine')
    case 'funny':
      return t('content.rating.labelFunny')
    case 'ai-slop':
      return t('content.rating.labelAiSlop')
    case 'misleading':
      return t('content.rating.labelMisleading')
    case 'spam':
      return t('content.rating.labelSpam')
    case undefined:
      return undefined
    default: {
      const _exhaustive: never = id
      return _exhaustive
    }
  }
}
