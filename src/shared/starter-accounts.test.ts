import { describe, expect, it } from 'vitest'
import { pubkeyFromNpub } from '../identity/x-identity-row'
import { STARTER_ACCOUNTS, STARTER_ACCOUNTS_MAX } from './starter-accounts'
import { isTwitterNumericId } from './x-identity'

describe('starter accounts', () => {
  it('is a short list of different people, by X ID and with valid keys', () => {
    expect(STARTER_ACCOUNTS.length).toBeLessThanOrEqual(STARTER_ACCOUNTS_MAX)
    const ids = STARTER_ACCOUNTS.map((row) => row.twitterId)
    expect(ids.every(isTwitterNumericId)).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
    for (const row of STARTER_ACCOUNTS) {
      expect(row.name.trim()).not.toBe('')
      expect(row.handle).toMatch(/^\w{1,15}$/)
      if (row.npub) expect(pubkeyFromNpub(row.npub)).toBeTruthy()
      if (row.picture) expect(row.picture).toMatch(/^https:\/\/pbs\.twimg\.com\//)
    }
  })
})
