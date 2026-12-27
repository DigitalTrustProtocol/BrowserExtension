import { describe, expect, it } from 'vitest'
import { isServerMode, parseAppMode, showsServerMode } from './app-mode'

describe('parseAppMode', () => {
  it('accepts server and falls back to live', () => {
    expect(parseAppMode('server')).toBe('server')
    expect(parseAppMode('demo')).toBe('demo')
    expect(parseAppMode('production')).toBe('production')
    expect(parseAppMode('nope')).toBe('production')
    expect(isServerMode(parseAppMode('server'))).toBe(true)
  })
})

describe('showsServerMode', () => {
  it('hides Server from everybody who is not in it', () => {
    expect(showsServerMode('production')).toBe(false)
    expect(showsServerMode('demo')).toBe(false)
    expect(showsServerMode(undefined)).toBe(false)
    expect(showsServerMode('server')).toBe(true)
  })
})
