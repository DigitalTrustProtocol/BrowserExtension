/** @vitest-environment happy-dom */
// Two keys with a Nostr profile each. Both profiles must be known, or Settings offers to
// create one that exists already, which replaces it on the relays.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

const A = 'a'.repeat(64)
const B = 'b'.repeat(64)
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
vi.mock('@shared/rpc.ts', () => ({
  rpc: async (method: string, params: { pubkey: string }) =>
    method === 'peekProfileMetadata' ? { name: params.pubkey.slice(0, 1), lud16: 'pay@example.com' } : undefined,
}))
vi.mock('./PanelSessionContext', () => ({ usePanelSession: () => ({ snapshot: null }) }))
vi.mock('./ViewerContext', () => ({ useViewer: () => ({ viewer: null }) }))
import { AccountProvider, useAccount } from './AccountContext'

it('knows the profile of every key', async () => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  chrome.runtime.sendMessage = (async () => ({ ok: true, data: [] })) as unknown as typeof chrome.runtime.sendMessage
  await chrome.storage.local.set({ accounts: [{ id: '1', pubkey: A, name: 'one' }, { id: '2', pubkey: B, name: 'two' }], activeAccountId: '1' })
  const Show = () => {
    useAccount()
    return null
  }
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<AccountProvider><Show /></AccountProvider>))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
  const { profileCache } = (await chrome.storage.local.get('profileCache')) as { profileCache: object }
  expect(Object.keys(profileCache).sort()).toEqual([A, B])
  await act(async () => root.unmount())
})
