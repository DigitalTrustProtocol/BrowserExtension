import { describe, expect, it } from 'vitest'
import {
  parseXTweetCreatedAtMs,
  readTweetCreatedAtMs,
} from './x-tweet-time'

describe('x proof time helpers', () => {
  it('parses GraphQL legacy created_at strings', () => {
    expect(parseXTweetCreatedAtMs('Wed Oct 10 20:19:24 +0000 2018')).toBe(
      Date.parse('Wed Oct 10 20:19:24 +0000 2018'),
    )
    expect(parseXTweetCreatedAtMs('')).toBeUndefined()
    expect(parseXTweetCreatedAtMs(null)).toBeUndefined()
  })

  it('reads created_at from a tweet record', () => {
    expect(
      readTweetCreatedAtMs({
        legacy: { created_at: 'Wed Oct 10 20:19:24 +0000 2018' },
      }),
    ).toBe(Date.parse('Wed Oct 10 20:19:24 +0000 2018'))
  })
})
