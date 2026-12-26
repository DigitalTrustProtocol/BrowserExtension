import { afterEach, describe, expect, it, vi } from 'vitest'

// The Google copy is off (google-key-copy.ts). These tests keep its code working.
vi.mock('../../vault/google-key-copy.ts', () => ({
  GOOGLE_KEY_COPY_ENABLED: true,
}))

import { resetChromeStorage } from '../../background/test-chrome-mock.ts'
import * as vault from '../../vault/vault.ts'
import * as accounts from '../accounts.ts'
import {
  buildEasyBlobFromPrivkey,
  writeEasyBlob,
} from '../../vault/easy-roaming.ts'
import { ACTIVE_X_ACCOUNT_SESSION_KEY } from '../../shared/active-x-session.ts'
import { runJustWorksProvision } from './onboarding-handlers.ts'
import { readLocalAccounts } from '../local-account-mirror.ts'
import { boundTwitterIdsOf } from '../x-binding.ts'

afterEach(async () => {
  try {
    if (await vault.exists()) await vault.destroy()
  } catch {
    /* ignore */
  }
  resetChromeStorage()
})

describe('runJustWorksProvision', () => {
  it('does not mint a key when there is no local vault and no Easy blob', async () => {
    await chrome.storage.session.set({
      [ACTIVE_X_ACCOUNT_SESSION_KEY]: {
        handle: 'alice',
        twitterId: '42',
        detectedAt: Date.now(),
      },
    })
    const result = await runJustWorksProvision()
    expect(result).toEqual({ ok: false, reason: 'no-local-key' })
    expect(await vault.hasUsableAccounts()).toBe(false)
  })

  it('derives a NIP-06 sub-account when a master seed already exists', async () => {
    const { account } = await accounts.generateNewAccount()
    account.boundTwitterIds = ['1']
    account.boundTwitterId = '1'
    account.boundUpdatedAt = Date.now()
    await vault.create('', {
      accounts: [account],
      activeAccountId: account.id,
    })
    vault.setAutoLockTimeout(0)
    await chrome.storage.session.set({
      [ACTIVE_X_ACCOUNT_SESSION_KEY]: {
        handle: 'bob',
        twitterId: '99',
        detectedAt: Date.now(),
      },
    })
    const result = await runJustWorksProvision()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.demoPending).toBe(false)
    expect(result.boundTwitterId).toBe('99')
    expect(result.accountId).not.toBe(account.id)
    const listed = vault.listAccounts()
    expect(listed).toHaveLength(2)
    expect(listed.some((row) => row.id === result.accountId)).toBe(true)
    const payload = vault.getDecryptedPayload()
    const sub = payload.accounts.find((row) => row.id === result.accountId)
    expect(sub?.derivationIndex).toBe(1)
    expect(sub?.mnemonic).toBe(account.mnemonic)
    expect(sub?.name).toBe('Nostr Key 1')
  })

  it('binds an existing unbound writable key and mirrors the X binding', async () => {
    const { account } = await accounts.generateNewAccount()
    await vault.create('', {
      accounts: [account],
      activeAccountId: account.id,
    })
    vault.setAutoLockTimeout(0)
    await chrome.storage.session.set({
      [ACTIVE_X_ACCOUNT_SESSION_KEY]: {
        handle: 'alice',
        twitterId: '42',
        detectedAt: Date.now(),
      },
    })
    const result = await runJustWorksProvision()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.demoPending).toBe(false)
    expect(result.boundTwitterId).toBe('42')
    expect(result.accountId).toBe(account.id)
    const { accounts: mirrored } = await readLocalAccounts()
    expect(mirrored).toHaveLength(1)
    expect(boundTwitterIdsOf(mirrored[0] ?? {})).toContain('42')
  })

  it('restores a Chrome Easy blob instead of minting a second identity', async () => {
    const { account } = await accounts.generateNewAccount()
    if (!account.privkey) throw new Error('expected privkey')
    const blob = await buildEasyBlobFromPrivkey(account.privkey, {
      accountName: account.name,
    })
    await writeEasyBlob(blob)
    const result = await runJustWorksProvision()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.demoPending).toBe(false)
    expect(vault.getActiveAccount()?.pubkey).toBe(account.pubkey)
  })
})
