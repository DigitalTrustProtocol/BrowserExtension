import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import './test-chrome-mock.ts'
import * as accounts from '../accounts/accounts.ts'
import {
  toLocalAccountEntry,
  writeLocalAccounts,
} from '../accounts/local-account-mirror.ts'
import { STORAGE_KEY } from '../shared/contracts.ts'
import { AttentionXRepository } from '../storage'
import * as vault from '../vault/vault.ts'
import { AttentionXBackend } from './backend.ts'

type Listener = (
  message: unknown,
  sender: unknown,
  respond: (value: unknown) => void,
) => boolean

it('answers after a failed start, as the user, when no password is set', async () => {
  vi.stubGlobal(
    'WebSocket',
    class {
      constructor() {
        throw new Error('no network in this test')
      }
    },
  )
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
  const { account } = await accounts.generateNewAccount('Mine')
  await vault.create('', { accounts: [account], activeAccountId: account.id })
  await writeLocalAccounts({
    accounts: [toLocalAccountEntry(account)],
    activeAccountId: account.id,
    markPersisted: true,
  })
  await chrome.storage.local.set({ [STORAGE_KEY]: { syncIntervalMinutes: 0 } })
  vault.lock() // What a stopped worker leaves.

  const listeners: Listener[] = []
  chrome.runtime.onMessage.addListener = ((listener: Listener) =>
    listeners.push(listener)) as never
  ;(chrome.windows as unknown as Record<string, unknown>).getAll = async () => []
  const open = vi.spyOn(AttentionXRepository, 'open')
  open.mockRejectedValueOnce(new Error('database is busy'))
  const maintenance = vi.spyOn(AttentionXBackend.prototype, 'runMaintenance')
  await import('./index.ts')
  await vi.waitFor(() => expect(open.mock.settledResults[0]?.type).toBe('rejected'))

  const answer = await new Promise((resolve) => {
    for (const listener of listeners) {
      listener({ type: 'GET_VIEWER', version: 1 }, { id: chrome.runtime.id }, resolve)
    }
  })
  expect(answer).toMatchObject({
    ok: true,
    data: { origin: 'operator', pubkey: account.pubkey },
  })
  // The user has not agreed yet, so no relay is asked.
  expect(maintenance).not.toHaveBeenCalled()
})
