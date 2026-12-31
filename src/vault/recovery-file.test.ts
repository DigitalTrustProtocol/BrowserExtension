import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetChromeStorage } from '../background/test-chrome-mock.ts'
import * as accounts from '../accounts/accounts.ts'
import { handlers as onboarding } from '../accounts/bg/onboarding-handlers.ts'
import {
  readLocalAccounts,
  toLocalAccountEntry,
  writeLocalAccounts,
} from '../accounts/local-account-mirror.ts'
import { readSavedKeys } from '../accounts/saved-keys.ts'
import { boundTwitterIdsOf } from '../accounts/x-binding.ts'
import { ACTIVE_X_ACCOUNT_SESSION_KEY } from '../shared/active-x-session.ts'
import { handlers as vaultHandlers } from './bg/vault-handlers.ts'
import { nsecEncode } from './crypto/bech32.ts'
import { ncryptsecEncode } from './crypto/nip49.ts'
import { mergeRoamingSyncIntoLocal } from './roaming-merge.ts'
import type { Account } from './types.ts'
import * as vault from './vault.ts'

type OpenResult = {
  ok: boolean
  reason?: string
  restored?: number
  alreadyHere?: number
  account?: Record<string, unknown> | null
}

function call<T>(
  map: Map<string, (params: Record<string, unknown>) => Promise<unknown>>,
  name: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const handler = map.get(name)
  if (!handler) throw new Error(`${name} missing`)
  return handler(params) as Promise<T>
}

const save = (password?: string) =>
  call<{ filename: string; text: string }>(
    vaultHandlers,
    'vault_buildRecoveryFile',
    password ? { password } : {},
  )
const open = (text: string, password?: string) =>
  call<OpenResult>(onboarding, 'onboarding_openRecoveryFile', {
    text,
    ...(password ? { password } : {}),
  })

async function openVault(list: Account[], password = ''): Promise<void> {
  await vault.create(password, { accounts: list, activeAccountId: list[0].id })
  await writeLocalAccounts({
    accounts: list.map((row) => toLocalAccountEntry(row)),
    activeAccountId: list[0].id,
    markPersisted: true,
  })
}

async function newKey(name: string, ...xIds: string[]): Promise<Account> {
  const { account } = await accounts.generateNewAccount(name)
  return {
    ...account,
    boundTwitterIds: xIds,
    boundTwitterId: xIds[0] ?? null,
    boundUpdatedAt: xIds.length > 0 ? 1 : null,
  }
}

/** What uninstalling does: everything stored by the extension is gone. */
async function loseEverything(): Promise<void> {
  if (await vault.exists()) await vault.destroy()
  resetChromeStorage()
}

function signedInOnX(twitterId: string): Promise<void> {
  return chrome.storage.session.set({
    [ACTIVE_X_ACCOUNT_SESSION_KEY]: {
      handle: 'someone',
      twitterId,
      detectedAt: Date.now(),
    },
  })
}

beforeEach(resetChromeStorage)
afterEach(async () => {
  await loseEverything()
  vi.restoreAllMocks()
})

describe('recovery file', () => {
  it('brings back every key with its name and X accounts after everything is lost', async () => {
    const first = await newKey('Private', '1', '2')
    const second = await newKey('Work', '3')
    await openVault([first, second])
    const { text, filename } = await save()
    expect(filename).toMatch(/^attention-recovery-\d{4}-\d\d-\d\d\.json$/)
    await loseEverything()

    const result = await open(text)

    expect(result).toMatchObject({ ok: true, restored: 2, alreadyHere: 0 })
    const back = vault.getDecryptedPayload().accounts
    expect(back.map((row) => [row.name, row.privkey, boundTwitterIdsOf(row)])).toEqual([
      ['Private', first.privkey, ['1', '2']],
      ['Work', second.privkey, ['3']],
    ])
    expect(vault.getActiveAccount()?.pubkey).toBe(first.pubkey)
    const local = await readLocalAccounts()
    expect(local.accounts).toHaveLength(2)
    expect(local.activeAccountId).toBe(vault.getActiveAccountId())
    expect(await readSavedKeys()).toEqual(new Set([first.pubkey, second.pubkey]))
  })

  it('never returns a secret to the screen', async () => {
    const key = await newKey('Main', '1')
    await openVault([key])
    const { text } = await save()
    await loseEverything()
    const result = JSON.stringify(await open(text))
    expect(result).not.toContain(key.privkey)
    expect(result).not.toContain('nsec1')
  })

  it('opens the key of the X user who is signed in', async () => {
    const first = await newKey('Private', '1')
    const second = await newKey('Work', '3')
    await openVault([first, second])
    const { text } = await save()
    await loseEverything()
    await signedInOnX('3')
    await open(text)
    expect(vault.getActiveAccount()?.pubkey).toBe(second.pubkey)
  })

  it('does not bind a key of another X user to the one signed in', async () => {
    await openVault([await newKey('Private', '1')])
    const { text } = await save()
    await loseEverything()
    await signedInOnX('99')
    await open(text)
    expect(boundTwitterIdsOf(vault.getActiveAccount()!)).toEqual(['1'])
  })

  it('asks for the password only when the file has one', async () => {
    const key = await newKey('Main', '1')
    await openVault([key])
    const { text } = await save('correct horse')
    expect(text).not.toContain('nsec1')
    await loseEverything()

    expect(await open(text)).toEqual({ ok: false, reason: 'password' })
    expect(await open(text, 'wrong horse')).toEqual({
      ok: false,
      reason: 'wrongPassword',
    })
    expect(await vault.exists()).toBe(false)
    expect(await open(text, 'correct horse')).toMatchObject({ ok: true, restored: 1 })
    expect(vault.getActiveAccount()?.pubkey).toBe(key.pubkey)
  })

  it('adds missing keys and leaves the keys and X accounts already here', async () => {
    const old = await newKey('Old', '1', '2')
    const shared = await newKey('Shared', '5')
    await openVault([old, shared])
    const { text } = await save()
    await loseEverything()
    const current = await newKey('Current', '1')
    await openVault([current, { ...shared, name: 'Renamed' }])

    expect(await open(text)).toMatchObject({ ok: true, restored: 1, alreadyHere: 1 })

    // Keys are listed by the second they were made in, so compare by name.
    const now = vault.listAccounts()
    expect(
      Object.fromEntries(now.map((row) => [row.name, boundTwitterIdsOf(row)])),
    ).toEqual({ Current: ['1'], Renamed: ['5'], Old: ['2'] })
    expect(now).toHaveLength(3)
    expect(vault.getActiveAccount()?.pubkey).toBe(current.pubkey)
  })

  it('gives a watch-only entry its key', async () => {
    const key = await newKey('Main', '1')
    await openVault([key])
    const { text } = await save()
    await loseEverything()
    const watch = accounts.importNpub(key.pubkey, 'Watching')
    await writeLocalAccounts({
      accounts: [toLocalAccountEntry(watch)],
      activeAccountId: watch.id,
    })
    expect(await open(text)).toMatchObject({ ok: true, restored: 1 })
    const local = await readLocalAccounts()
    expect(local.accounts).toHaveLength(1)
    expect(local.accounts[0].readOnly).toBe(false)
    expect(local.activeAccountId).toBe(local.accounts[0].id)
  })

  it('does not touch a locked vault', async () => {
    const key = await newKey('Main', '1')
    await openVault([key])
    const { text } = await save()
    await loseEverything()
    await openVault([await newKey('Current')], 'some-password')
    vault.lock()
    expect(await open(text)).toEqual({ ok: false, reason: 'vaultLocked' })
    expect(await vault.unlock('some-password')).toBe(true)
    expect(vault.listAccounts().map((row) => row.name)).toEqual(['Current'])
  })

  it('reads the other key files: private key, encrypted key and recovery phrase', async () => {
    const key = await newKey('Main')
    const files: [string, string?][] = [
      [`${nsecEncode(key.privkey!)}\n`],
      [await ncryptsecEncode(key.privkey!, 'a password'), 'a password'],
      [`${key.mnemonic!.split(' ').join('\n')}\n`],
    ]
    for (const [text, password] of files) {
      expect(await open(text, password)).toMatchObject({ ok: true, restored: 1 })
      expect(vault.getActiveAccount()?.pubkey).toBe(key.pubkey)
      await loseEverything()
    }
  })

  it('stores nothing when the file is damaged, foreign or newer', async () => {
    await openVault([await newKey('One'), await newKey('Two')])
    const { text } = await save()
    await loseEverything()
    const damaged = JSON.parse(text)
    damaged.keys[1].nsec = damaged.keys[1].nsec.slice(0, -4)
    const otherWords = JSON.parse(text)
    otherWords.keys[1].words = otherWords.keys[0].words
    const otherIndex = JSON.parse(text)
    otherIndex.keys[1].index = 1
    const badIndex = JSON.parse(text)
    badIndex.keys[1].index = '1'
    const twelveWords = JSON.parse(text)
    twelveWords.keys[1].words = 'abandon '.repeat(11) + 'about'
    const incomplete = JSON.parse(text)
    delete incomplete.keys[1].nsec
    const newer = { ...JSON.parse(text), version: 3 }
    for (const [content, reason] of [
      ['', 'unreadable'],
      ['hello', 'unreadable'],
      ['{"v":1,"salt":"","iv":"","ct":""}', 'unreadable'],
      [text.slice(0, 200), 'unreadable'],
      [JSON.stringify(damaged), 'unreadable'],
      [JSON.stringify(incomplete), 'unreadable'],
      [JSON.stringify(otherWords), 'unreadable'],
      [JSON.stringify(otherIndex), 'unreadable'],
      [JSON.stringify(badIndex), 'unreadable'],
      [JSON.stringify(twelveWords), 'unreadable'],
      ['abandon '.repeat(11) + 'about', 'unreadable'],
      [JSON.stringify(newer), 'newer'],
    ]) {
      expect(await open(content), content.slice(0, 40)).toEqual({ ok: false, reason })
    }
    expect(await vault.exists()).toBe(false)
  })
})

describe('the recovery phrase of a key', () => {
  const phrases = () =>
    vault
      .getDecryptedPayload()
      .accounts.map((row) => [row.pubkey, row.type, row.mnemonic, row.derivationIndex])

  /** Locking with a password is slow on purpose, and slower beside other tests. */
  const LOCKING_MS = 30_000

  /** A main key, its sub-account, and one that was pasted. */
  async function threeKeys(): Promise<Account[]> {
    const main = await newKey('Main', '1')
    const pasted = await newKey('Pasted')
    return [
      main,
      await accounts.createFromMnemonicAtIndex(main.mnemonic!, 3, 'Sub'),
      await accounts.importNsec(pasted.privkey!, 'Pasted'),
    ]
  }

  it('is 24 words, also for a login with email, password and PIN', async () => {
    expect((await newKey('Main')).mnemonic!.split(' ')).toHaveLength(24)
    await call(onboarding, 'onboarding_credentialCreate', {
      email: 'alice@example.com',
      password: 'CorrectHorse1!',
      pin: '4242',
    })
    expect(vault.getDecryptedPayload().accounts[0].mnemonic!.split(' ')).toHaveLength(24)
  })

  it.each([undefined, 'correct horse'])(
    'comes back with the key and its number, password: %s',
    async (password) => {
      await openVault(await threeKeys())
      const before = phrases()
      const { text } = await save(password)
      await loseEverything()
      expect(await open(text, password)).toMatchObject({ ok: true, restored: 3 })
      expect(phrases()).toEqual(before)
      expect(before.map((row) => row[1])).toEqual(['generated', 'generated', 'nsec'])
    },
    LOCKING_MS,
  )

  it('cannot be read in a file with a password', async () => {
    const keys = await threeKeys()
    await openVault(keys)
    const { text } = await save('correct horse')
    for (const { mnemonic, privkey } of keys) {
      if (mnemonic) expect(text).not.toContain(mnemonic.split(' ').slice(0, 2).join(' '))
      expect(text).not.toContain(nsecEncode(privkey!))
    }
    expect(JSON.parse(text).keys.map((key: object) => 'words' in key)).toEqual(
      [false, false, false],
    )
  }, LOCKING_MS)

  it('is refused when the locked words were changed or belong to another key', async () => {
    await openVault([await newKey('One'), await newKey('Two')])
    const { text } = await save('correct horse')
    await loseEverything()
    const swapped = JSON.parse(text)
    swapped.keys[0].encryptedWords = swapped.keys[1].encryptedWords
    const changed = JSON.parse(text)
    const locked: string = changed.keys[0].encryptedWords
    changed.keys[0].encryptedWords =
      locked.slice(0, 80) + (locked[80] === 'A' ? 'B' : 'A') + locked.slice(81)
    for (const file of [swapped, changed]) {
      expect(await open(JSON.stringify(file), 'correct horse')).toEqual({
        ok: false,
        reason: 'unreadable',
      })
    }
    expect(await vault.exists()).toBe(false)
  }, LOCKING_MS)

  it('is added to a key that is here without it, and nothing else changes', async () => {
    const key = await newKey('Main', '1')
    await openVault([key])
    const { text } = await save()
    await loseEverything()
    const pasted = await accounts.importNsec(key.privkey!, 'My name')
    await openVault([pasted])

    expect(await open(text)).toMatchObject({ ok: true, restored: 0, alreadyHere: 1 })

    expect(phrases()).toEqual([[key.pubkey, 'generated', key.mnemonic, 0]])
    expect(vault.listAccounts()).toMatchObject([{ id: pasted.id, name: 'My name' }])
    expect((await readLocalAccounts()).accounts).toMatchObject([
      { id: pasted.id, name: 'My name', type: 'generated', readOnly: false },
    ])
    // It is in the stored vault, not only in memory.
    vault.lock()
    expect(await vault.unlock('')).toBe(true)
    expect(phrases()[0][2]).toBe(key.mnemonic)
  })

  it('is kept when it is typed in beside another one, and sub-accounts stay with the first', async () => {
    const first = await newKey('First')
    await openVault([first])
    const second = await newKey('Second')
    const { account } = await call<{ account: Account }>(
      onboarding,
      'onboarding_validateMnemonic',
      { mnemonic: `  ${second.mnemonic!.toUpperCase().replaceAll(' ', '\n')} ` },
    )
    await call(onboarding, 'onboarding_addToVault', { account })
    expect(phrases().map((row) => row[2])).toEqual([first.mnemonic, second.mnemonic])

    const sub = await call<{ account: Account; derivationIndex: number }>(
      onboarding,
      'onboarding_generateSubAccount',
    )
    expect(sub.derivationIndex).toBe(1)
    expect(sub.account.pubkey).toBe(
      (await accounts.createFromMnemonicAtIndex(first.mnemonic!, 1)).pubkey,
    )
  })

  it('is refused with 12 words', async () => {
    await expect(
      call(onboarding, 'onboarding_validateMnemonic', {
        mnemonic: 'abandon '.repeat(11) + 'about',
      }),
    ).rejects.toThrow('Invalid mnemonic')
  })

  it('is in the protected file that setup offers for a key that is not stored yet', async () => {
    const made = await call<{ account: Account; mnemonic: string }>(
      onboarding,
      'onboarding_generateAccount',
    )
    await expect(call(onboarding, 'onboarding_buildRecoveryFile', {})).rejects.toThrow()
    const { text } = await call<{ text: string }>(onboarding, 'onboarding_buildRecoveryFile', {
      password: 'correct horse',
    })
    await loseEverything()
    expect(await open(text, 'correct horse')).toMatchObject({ ok: true, restored: 1 })
    expect(phrases()).toEqual([[made.account.pubkey, 'generated', made.mnemonic, 0]])
  }, LOCKING_MS)
})

describe('keys that still need a backup', () => {
  it('a new browser key does; one the user typed in does not', async () => {
    await call(onboarding, 'onboarding_easyCreate')
    expect((await readSavedKeys()).size).toBe(0)
    await loseEverything()

    const { privkey } = await newKey('Mine')
    const { account } = await call<{ account: Account }>(
      onboarding,
      'onboarding_validateNsec',
      { input: nsecEncode(privkey!) },
    )
    await call(onboarding, 'onboarding_createVault', { account, password: '' })
    expect(await readSavedKeys()).toEqual(new Set([account.pubkey]))
  })
})

describe('Google copy while it is off', () => {
  it('creates and binds a key without writing any secret or binding to Chrome Sync', async () => {
    await signedInOnX('1')
    await call(onboarding, 'onboarding_easyCreate')
    expect(boundTwitterIdsOf(vault.getActiveAccount()!)).toEqual(['1'])
    expect(Object.keys(await chrome.storage.sync.get(null))).toEqual(['myPubkey'])
  })

  it('leaves an older copy alone until its key is deleted', async () => {
    const kept = await newKey('Kept')
    const gone = await newKey('Gone', '2')
    const entry = (key: Account, xId: string) => ({
      version: 2,
      updatedAt: 1,
      ncryptsec: 'ncryptsec1x',
      pubkeyHint: key.pubkey,
      boundTwitterId: xId,
      boundUpdatedAt: 1,
    })
    const copies = {
      easyAccountBlob: {
        version: 1,
        updatedAt: 1,
        ncryptsec: 'ncryptsec1x',
        pubkeyHint: gone.pubkey,
      },
      easyAccountBlobs: {
        version: 2,
        byTwitterId: { '1': entry(kept, '1'), '2': entry(gone, '2') },
      },
    }
    await chrome.storage.sync.set(copies)
    expect(await mergeRoamingSyncIntoLocal()).toEqual({ restored: 0, removed: 0 })
    await openVault([await newKey('Current'), gone])
    expect(await chrome.storage.sync.get(null)).toMatchObject(copies)

    await call(vaultHandlers, 'vault_removeAccount', { accountId: gone.id })

    const left = (await chrome.storage.sync.get(null)) as Record<string, unknown>
    expect(left.easyAccountBlob).toBeUndefined()
    expect(left.easyAccountBlobs).toEqual({
      version: 2,
      byTwitterId: { '1': copies.easyAccountBlobs.byTwitterId['1'] },
    })
  })
})
