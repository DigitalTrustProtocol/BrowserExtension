/** @vitest-environment happy-dom */
// A panel that opens on a locked vault must not spend one of the five password attempts.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@shared/rpc.ts', () => ({ rpc: (...a: unknown[]) => rpc(...a) }))
vi.mock('@shared/rpc.js', () => ({ rpc: (...a: unknown[]) => rpc(...a) }))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
vi.mock('../../context/PanelSessionContext', () => ({
  usePanelSession: () => ({
    // A vault with a password (locks after 15 minutes), locked now.
    snapshot: { route: 'unlock', vault: { kind: 'locked', neverLock: false, accountCount: 1 } },
  }),
}))
vi.mock('../../context/AccountContext', () => ({
  useAccount: () => ({ displayName: 'Alex', avatarUrl: null, initial: 'A' }),
}))
import { VaultProvider } from '../../context/VaultContext'
import UnlockModal from './UnlockModal'

beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  rpc.mockImplementation(async (method: string) => {
    if (method === 'vault_unlock') return false
    if (method === 'vault_getAutoLock') return 900_000
    return true
  })
})

it('does not try an empty password on a vault that has one', async () => {
  // As happens each time the panel opens, or the tab goes from another site back to X.
  for (let visit = 0; visit < 5; visit += 1) {
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <VaultProvider>
          <UnlockModal visible fullScreen />
        </VaultProvider>,
      ),
    )
    await act(async () => root.unmount())
  }
  expect(rpc.mock.calls.filter(([method]) => method === 'vault_unlock')).toEqual([])
})
