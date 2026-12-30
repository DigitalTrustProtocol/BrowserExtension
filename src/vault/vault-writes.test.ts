import { afterEach, expect, it, vi } from 'vitest'
import { resetChromeStorage } from '../background/test-chrome-mock.ts'
import * as accounts from '../accounts/accounts.ts'
import { handlers } from './bg/vault-handlers.ts'
import * as vault from './vault.ts'

afterEach(async () => {
  vi.restoreAllMocks()
  await vault.destroy()
  resetChromeStorage()
})

const call = (name: string, params: Record<string, unknown>) =>
  handlers.get(name)!(params)
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function openVault(password: string): Promise<string> {
  const { account } = await accounts.generateNewAccount('Mine')
  account.boundTwitterIds = ['111']
  await vault.create(password, {
    accounts: [account],
    activeAccountId: account.id,
  })
  return account.id
}

/** A write takes time. `onWrite` runs while the first one is on its way. */
function slowWrites(onWrite?: () => void): Array<Record<string, unknown>> {
  const real = chrome.storage.local.set.bind(chrome.storage.local)
  const writes: Array<Record<string, unknown>> = []
  vi.spyOn(chrome.storage.local, 'set').mockImplementation(
    async (items: Record<string, unknown>) => {
      writes.push(items)
      if (writes.length === 1) onWrite?.()
      await pause(20)
      await real(items)
    },
  )
  return writes
}

it('opens with the new password after a save that ran while it changed', async () => {
  const id = await openVault('first-password')
  let note: Promise<void> | undefined
  slowWrites(() => {
    note = vault.setAccountBindingSetup(id, { twitterId: '111', bioUpdatedAt: 1 })
  })
  await call('vault_changePassword', {
    currentPassword: 'first-password',
    newPassword: 'second-password',
  })
  await note
  await vault.updateAccountName(id, 'Renamed')

  vault.lock()
  expect(await vault.unlock('first-password')).toBe(false)
  expect(await vault.unlock('second-password')).toBe(true)
  expect(vault.listAccounts()[0]?.name).toBe('Renamed')
  expect(vault.getAccountById(id)?.xBindingMeta?.['111']?.bioUpdatedAt).toBe(1)
})

it('keeps a key that is added while a password is being set', async () => {
  await openVault('')
  await chrome.storage.local.set({ autoLockMs: 0 })
  const { account: second } = await accounts.generateNewAccount('Second')
  const setting = call('vault_setAutoLock', {
    ms: 900_000,
    password: 'first-password',
  })
  await pause(5)
  await vault.addAccount(second)
  await setting
  vault.lock()
  await vault.unlock('first-password')
  expect(vault.listAccounts().map((row) => row.name)).toEqual(['Mine', 'Second'])
})

it('stores the vault and whether it has a password in one write', async () => {
  const writes = slowWrites()
  await openVault('')
  await call('vault_setAutoLock', { ms: 900_000, password: 'first-password' })
  await call('vault_setAutoLock', { ms: 0, currentPassword: 'first-password' })
  expect(
    writes.filter((items) => 'keyVault' in items).map((items) => items.autoLockMs),
  ).toEqual([0, 900_000, 0])
})

it('checks a password on an open vault without going back to what is stored', async () => {
  const id = await openVault('')
  slowWrites()
  const rename = vault.updateAccountName(id, 'Renamed')
  expect(await vault.unlock('')).toBe(true)
  await rename
  expect(await vault.unlock('wrong-password')).toBe(false)
  expect(vault.isLocked()).toBe(false)
  expect(vault.listAccounts()[0]?.name).toBe('Renamed')
})
