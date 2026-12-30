/** @vitest-environment happy-dom */
// The worker did not remove the key, so the panel must not say that it did.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const account = { id: 'k1', pubkey: 'a'.repeat(64), name: 'My key', type: 'generated' }
const rpc = vi.fn()
vi.mock('@shared/rpc.ts', () => ({ rpc: (...a: unknown[]) => rpc(...a) }))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
vi.mock('../../context/VaultContext', () => ({
  useVault: () => ({ exists: true, locked: false }),
}))
vi.mock('../../context/AccountContext', () => ({
  useAccount: () => ({
    accounts: [account],
    chromeForAccount: () => ({ displayName: 'My key' }),
    reload: vi.fn(),
    operatorBindings: [],
  }),
}))
import { UserKeyHub } from './UsersSection'

let host: HTMLDivElement
let root: Root
beforeEach(async () => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  // Chrome stopped the idle worker. The click starts it again, and it is not unlocked yet.
  rpc.mockImplementation(async (method: string) => {
    if (method === 'vault_removeAccount') throw new Error('Vault is locked')
    return undefined
  })
  await chrome.storage.local.set({ accounts: [account], activeAccountId: 'k1', keyVault: { salt: 's', iv: 'i', ciphertext: 'c' } })
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(async () => act(async () => root.unmount()))

it('keeps the key in the list and says why, when the vault did not remove it', async () => {
  const nothing = () => undefined
  await act(async () =>
    root.render(
      <UserKeyHub accountId="k1" onOpenProfile={nothing} onOpenSecurity={nothing} onOpenRoaming={nothing} onOpenBinding={nothing} />,
    ),
  )
  const click = (label: string) =>
    act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click())
  await click('account.remove')
  await click('common.remove')
  const stored = (await chrome.storage.local.get(['accounts', 'keyVault'])) as Record<string, unknown>
  expect(stored.keyVault).toBeTruthy() // The key itself is still there.
  expect(stored.accounts).toEqual([account])
  expect(host.textContent).toContain('Vault is locked')
})
