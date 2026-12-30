/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const FIRST = 'a'.repeat(64)
const rpc = vi.fn()
const account = vi.hoisted(() => ({ active: { pubkey: '' }, reload: () => undefined }))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
vi.mock('@shared/rpc.js', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('../../context/PanelSessionContext', () => ({
  usePanelSession: () => ({ snapshot: { appMode: 'production' } }),
}))
vi.mock('../../context/AccountContext', () => ({ useAccount: () => ({ ...account }) }))
import EditProfileOverlay from './EditProfileOverlay'

let host: HTMLDivElement
let root: Root
const onClose = vi.fn()
const prefill = { name: 'New name' }
const known = { name: 'Old name', lud16: 'pay@example.com', pronouns: 'they' } as { name: string }
const render = () =>
  act(async () =>
    root.render(
      <EditProfileOverlay visible onClose={onClose} xPrefill={prefill} pubkey={FIRST} known={known} />,
    ),
  )
const press = (label: string) =>
  act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click())

beforeEach(async () => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  account.active = { pubkey: FIRST }
  onClose.mockReset()
  rpc.mockReset()
  host = document.createElement('div')
  root = createRoot(host)
  await render()
})
afterEach(async () => act(async () => root.unmount()))

it('names the key, and keeps every field of the profile it replaces', async () => {
  rpc.mockResolvedValue({ ok: true, sent: 1, failed: 0 })
  await press('profileEdit.publish')
  await press('profileEdit.confirmPublish')
  const params = rpc.mock.calls.find(([method]) => method === 'signAndPublishEvent')![1]
  expect(params.pubkey).toBe(FIRST)
  expect(JSON.parse(params.event.content)).toMatchObject({
    name: 'New name',
    lud16: 'pay@example.com',
    pronouns: 'they',
  })
  expect(host.textContent).toContain('profileEdit.published')
})

it('says that publishing failed when no relay took it, and lets the user try again', async () => {
  rpc.mockResolvedValue({ ok: true, sent: 0, failed: 3 })
  await press('profileEdit.publish')
  await press('profileEdit.confirmPublish')
  expect(host.textContent).toContain('profileEdit.publishFailed')
  expect(host.textContent).toContain('profileEdit.confirmPublish')
  expect(rpc.mock.calls.map(([method]) => method)).not.toContain('updateProfileCache')
})

it('closes when another key becomes the active one', async () => {
  await press('profileEdit.publish')
  expect(onClose).not.toHaveBeenCalled()
  account.active = { pubkey: 'b'.repeat(64) }
  await render()
  expect(onClose).toHaveBeenCalled()
})
