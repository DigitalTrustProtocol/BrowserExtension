import { describe, expect, it } from 'vitest'
import manifest from '../../public/manifest.json'
import {
  isServerMode,
  parseAppMode,
  SERVER_MODE_HOSTS,
  SERVER_MODE_OFFERED,
  showsServerMode,
} from './app-mode'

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

  it('asks for the sites of Server mode only while it is offered', () => {
    const asked: { host_permissions: string[]; optional_host_permissions?: string[] } = manifest
    const extra = SERVER_MODE_OFFERED ? SERVER_MODE_HOSTS : undefined
    expect(asked.host_permissions).toEqual([
      'https://x.com/*',
      'https://twitter.com/*',
      ...(extra?.host_permissions ?? []),
    ])
    expect(asked.optional_host_permissions ?? []).toEqual([
      ...(extra?.optional_host_permissions ?? []),
    ])
  })
})
