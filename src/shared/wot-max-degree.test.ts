import { describe, expect, it } from 'vitest'
import { networkDepth, WOT_DEGREES } from './wot-max-degree'

describe('networkDepth', () => {
  it('is one step less, and always has the people the user trusts directly', () => {
    expect(WOT_DEGREES.map(networkDepth)).toEqual([1, 1, 2, 3, 4, 5, 6])
  })
})
