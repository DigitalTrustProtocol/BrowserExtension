import { describe, expect, it } from 'vitest'
import privacyNotes from '../../PRIVACY.md?raw'
import privacyPolicy from '../../docs/privacy.html?raw'
import { DEFAULT_RELAYS, LIVE_RELAYS, defaultRelaysFor } from './default-relays'

describe('default relays', () => {
  it('publishes to nobody else unless the build is live', () => {
    for (const mode of [undefined, '', 'production', 'development', 'test']) {
      expect(defaultRelaysFor(mode)).toEqual(['ws://relay.trust.dance:7777'])
    }
    expect(DEFAULT_RELAYS).toEqual(['ws://relay.trust.dance:7777'])
  })

  it('gives users the own relay and public ones, all encrypted', () => {
    expect(defaultRelaysFor('live')).toEqual(LIVE_RELAYS)
    expect(LIVE_RELAYS[0]).toBe('wss://relay.trust.dance')
    expect(LIVE_RELAYS.length).toBeGreaterThanOrEqual(4)
    expect(LIVE_RELAYS.every((url) => url.startsWith('wss://'))).toBe(true)
  })

  it.each([
    ['PRIVACY.md', privacyNotes],
    ['docs/privacy.html', privacyPolicy],
  ])('%s names every live relay', (_file, text) => {
    for (const url of LIVE_RELAYS) expect(text).toContain(url.replace('wss://', ''))
  })
})
