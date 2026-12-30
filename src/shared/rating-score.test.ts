import { describe, expect, it } from 'vitest'
import {
  averageRatingScore,
  formatRatingStars,
  ratingScoreTone,
} from './rating-score'

describe('averageRatingScore', () => {
  it('is the mean of claim scores', () => {
    expect(averageRatingScore([80, 40])).toBe(60)
    expect(averageRatingScore([100])).toBe(100)
  })

  it('is null when there are no claims', () => {
    expect(averageRatingScore([])).toBeNull()
  })
})

describe('formatRatingStars', () => {
  it('is what people click, with one decimal for an average', () => {
    expect([0, 20, 80, 100].map(formatRatingStars)).toEqual(['0', '1', '4', '5'])
    // Some languages write 3,3.
    expect(formatRatingStars(200 / 3).replace(',', '.')).toBe('3.3')
    expect(formatRatingStars(99.9)).toBe('5')
    expect(formatRatingStars(140)).toBe('5')
  })
})

describe('ratingScoreTone', () => {
  it('uses the same 25 / 75 cuts as trust', () => {
    expect(ratingScoreTone(null)).toBe('neutral')
    expect(ratingScoreTone(100)).toBe('trust')
    expect(ratingScoreTone(75)).toBe('trust')
    expect(ratingScoreTone(74)).toBe('question')
    expect(ratingScoreTone(25)).toBe('question')
    expect(ratingScoreTone(24)).toBe('misleading')
    expect(ratingScoreTone(0)).toBe('misleading')
  })

  it('turns 71 green when green is 60', () => {
    expect(ratingScoreTone(71, { red: 25, green: 60 })).toBe('trust')
    expect(ratingScoreTone(71, { red: 25, green: 75 })).toBe('question')
  })
})
