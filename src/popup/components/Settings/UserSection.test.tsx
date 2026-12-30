/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const KEY = 'a'.repeat(64)
const rpc = vi.fn()
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
vi.mock('@shared/rpc.ts', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('../../context/VaultContext', () => ({ useVault: () => ({ exists: true, locked: false }) }))
vi.mock('../../context/AccountContext', () => ({
  useAccount: () => ({
    accounts: [{ id: '1', pubkey: KEY, type: 'generated', boundTwitterIds: ['7'] }],
    activeId: '1',
    profileCache: {},
    operatorBindings: [{ twitterId: '7', displayName: 'Sample' }],
    activeXTwitterId: '7',
    activeXHandle: null,
    displayName: 'Sample',
  }),
}))
vi.mock('../EditProfile/EditProfileOverlay', () => ({
  default: (props: { visible: boolean; pubkey?: string; known?: unknown }) =>
    props.visible ? <p data-dialog>{JSON.stringify([props.pubkey, props.known])}</p> : null,
}))
import UserSection from './UserSection'

let host: HTMLDivElement
let root: Root
const create = async () => {
  await act(async () => root.render(<UserSection accountId="1" />))
  await act(async () =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'account.kind0Create')!.click(),
  )
}
beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  rpc.mockReset()
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(async () => act(async () => root.unmount()))

it('gives the dialog the profile that the relays have', async () => {
  rpc.mockResolvedValue({ name: 'There already', nip05: 'me@example.com' })
  await create()
  expect(rpc).toHaveBeenCalledWith('loadProfileToReplace', { pubkey: KEY })
  expect(host.querySelector('[data-dialog]')!.textContent).toContain('me@example.com')
})

it('creates nothing while nobody knows whether there is a profile', async () => {
  rpc.mockRejectedValue(new Error('Relay query closed before EOSE'))
  await create()
  expect(host.querySelector('[data-dialog]')).toBeNull()
  expect(host.querySelector('[role="alert"]')!.textContent).toBe('account.kind0Unknown')
})
