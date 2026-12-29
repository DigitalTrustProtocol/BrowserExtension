import { describe, expect, it } from 'vitest'
import { collectNpubsInText } from './npub-text'
import { accountsMatch, normalizeXAccount } from './x-account'

describe('X accounts', () => {
  it('normalizes destination accounts and rejects invalid IDs', () => {
    expect(normalizeXAccount('@NASA', '11348282')).toEqual({
      handle: 'nasa',
      twitterId: '11348282',
    })
    expect(() => normalizeXAccount('bad handle!', '1')).toThrow()
    expect(() => normalizeXAccount('nasa', 'abc')).toThrow()
  })

  it('requires active account handle and numeric ID to match destination', () => {
    const destination = { handle: 'nasa', twitterId: '11348282' }
    expect(
      accountsMatch({ handle: 'NASA', twitterId: '11348282' }, destination),
    ).toBe(true)
    expect(
      accountsMatch({ handle: 'nasa', twitterId: '999' }, destination),
    ).toBe(false)
    expect(accountsMatch({ handle: 'nasa' }, destination)).toBe(false)
  })
})

it('finds each key in a text once', () => {
  const npub = 'npub1aten0ysxqss2647qfte24kvy69s8zszweljf59te3kwcpv997nyqxrq4tx'
  expect(collectNpubsInText(`me: ${npub}, ${npub.toUpperCase()}`)).toEqual([npub])
  expect(collectNpubsInText('npub1 nothing here')).toEqual([])
})
