import { afterEach, beforeEach, expect, it } from 'vitest'
import { resetChromeStorage } from '../../background/test-chrome-mock.ts'
import { ACTIVE_X_ACCOUNT_SESSION_KEY } from '../../shared/active-x-session.ts'
import { handlers as vaultHandlers } from '../../vault/bg/vault-handlers.ts'
import type { Account } from '../../vault/types.ts'
import * as vault from '../../vault/vault.ts'
import * as accounts from '../accounts.ts'
import {
  readLocalAccounts,
  toLocalAccountEntry,
  writeLocalAccounts,
} from '../local-account-mirror.ts'
import { handlers } from './onboarding-handlers.ts'

let mine: Account
let other: Account

beforeEach(async () => {
  mine = (await accounts.generateNewAccount('Mine')).account
  mine.boundTwitterIds = ['111']
  other = (await accounts.generateNewAccount('Other')).account
  other.boundTwitterIds = ['222']
  await vault.create('', { accounts: [mine, other], activeAccountId: mine.id })
  await writeLocalAccounts({
    accounts: [mine, other].map((row) => toLocalAccountEntry(row)),
    activeAccountId: mine.id,
    markPersisted: true,
  })
  await signedIn('111')
})

afterEach(async () => {
  await vault.destroy()
  resetChromeStorage()
})

function signedIn(twitterId: string): Promise<void> {
  return chrome.storage.session.set({
    [ACTIVE_X_ACCOUNT_SESSION_KEY]: {
      handle: 'someone',
      twitterId,
      detectedAt: Date.now(),
    },
  })
}

async function addKey(): Promise<string> {
  const { account } = (await handlers.get('onboarding_generateAccount')!({})) as {
    account: { id: string }
  }
  await handlers.get('onboarding_addToVault')!({ account })
  return account.id
}

async function expectActive(id: string): Promise<void> {
  expect(vault.getActiveAccountId()).toBe(id)
  expect((await readLocalAccounts()).activeAccountId).toBe(id)
  const { myPubkey } = await chrome.storage.sync.get('myPubkey')
  if (myPubkey) expect(myPubkey).toBe(vault.getActivePubkey())
}

it('keeps the key of the signed-in X user when a key is added', async () => {
  const added = await addKey()
  expect(vault.getAccountById(added)).not.toBeNull()
  await expectActive(mine.id)
})

it('keeps it when a watch-only key is added', async () => {
  const account = accounts.importNpub('ab'.repeat(32))
  await handlers.get('onboarding_saveReadOnly')!({ account })
  await expectActive(mine.id)
})

it('keeps it when another X user is connected', async () => {
  await vaultHandlers.get('bindAccountToX')!({
    accountId: mine.id,
    twitterId: '222',
    reassign: true,
  })
  await signedIn('111')
  await vaultHandlers.get('bindAccountToX')!({
    accountId: other.id,
    twitterId: '222',
    reassign: true,
  })
  await expectActive(mine.id)
})

it('uses an added or connected key when the signed-in X user had none', async () => {
  await signedIn('333')
  const added = await addKey()
  await expectActive(added)
  await signedIn('444')
  await vaultHandlers.get('bindAccountToX')!({
    accountId: other.id,
    twitterId: '444',
  })
  await expectActive(other.id)
})
