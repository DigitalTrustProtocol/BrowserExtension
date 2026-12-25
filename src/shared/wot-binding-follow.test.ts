import { describe, expect, it } from 'vitest'
import { BINDING_FOLLOW_LEVELS, normalizeBindingFollow } from './wot-binding-follow'

describe('normalizeBindingFollow', () => {
  it('keeps every level', () => {
    for (const level of BINDING_FOLLOW_LEVELS) expect(normalizeBindingFollow(level)).toBe(level)
  })

  it('falls back to network, so a bad value never turns on bio-only', () => {
    for (const value of [undefined, null, '', 'BIO', 3, {}]) {
      expect(normalizeBindingFollow(value)).toBe('network')
    }
  })
})
