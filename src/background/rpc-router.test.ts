import { afterEach, expect, it, vi } from 'vitest'
import { resetChromeStorage } from './test-chrome-mock.ts'
import * as accounts from '../accounts/accounts.ts'
import { buildRecoveryFile } from '../vault/recovery-file.ts'
import * as vault from '../vault/vault.ts'
import { handleRpcRequest, startVaultRuntime, vaultReady } from './rpc-router.ts'

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await vault.destroy()
  resetChromeStorage()
})

/** What Chrome leaves of a vault without a password when it stops the worker. */
async function stoppedWorker(): Promise<void> {
  const { account } = await accounts.generateNewAccount('Mine')
  await vault.create('', { accounts: [account], activeAccountId: account.id })
  await chrome.storage.local.set({ activeAccountId: account.id })
  vault.lock()
}

it('answers a click that wakes the worker with the vault open', async () => {
  await stoppedWorker()
  const start = startVaultRuntime()
  await expect(
    handleRpcRequest({ method: 'vault_buildRecoveryFile', params: {} }),
  ).resolves.toHaveProperty('text')
  await start
})

it('keeps the keys of a recovery file that is opened while the worker starts', async () => {
  const { account } = await accounts.generateNewAccount('From file')
  const { text } = await buildRecoveryFile({
    accounts: [account],
    activeAccountId: account.id,
  })
  await stoppedWorker()
  // Two unlocks at once, and the one that began last also ends last.
  const derive = crypto.subtle.deriveKey.bind(crypto.subtle)
  vi.spyOn(crypto.subtle, 'deriveKey')
    .mockImplementationOnce(derive as never)
    .mockImplementationOnce((async (...args: Parameters<typeof derive>) => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      return derive(...args)
    }) as never)
  const start = startVaultRuntime()
  await handleRpcRequest({
    method: 'onboarding_openRecoveryFile',
    params: { text },
  })
  await start
  vault.lock()
  await vault.unlock('')
  expect(vault.listAccounts().map((row) => row.name)).toContain('From file')
})

it('does not hold back messages when storage fails or never answers', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const get = vi.spyOn(chrome.storage.local, 'get')
  get.mockRejectedValueOnce(new Error('disk'))
  await startVaultRuntime()
  await vaultReady()

  vi.useFakeTimers()
  get.mockReturnValueOnce(new Promise(() => undefined) as never)
  void startVaultRuntime()
  const ready = vi.fn()
  void vaultReady().then(ready)
  await vi.advanceTimersByTimeAsync(4_000)
  expect(ready).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1_000)
  expect(ready).toHaveBeenCalled()
})
