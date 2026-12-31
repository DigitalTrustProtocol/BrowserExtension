import { describe, expect, it } from 'vitest'
import { shortNote } from './note-text'

describe('shortNote', () => {
  it('is one line, and nothing when it is too long for a card', () => {
    expect(shortNote(' one\n\n\n\n\ntwo ')).toBe('one two')
    expect(shortNote(undefined)).toBe('')
    expect(shortNote(' \n\t')).toBe('')
    expect(shortNote('x'.repeat(144))).toHaveLength(144)
    expect(shortNote('x'.repeat(145))).toBe('')
    expect(shortNote('x '.repeat(100_000))).toBe('')
  })

  it('counts an emoji as one', () => {
    expect(shortNote('🙂'.repeat(144))).not.toBe('')
  })
})
