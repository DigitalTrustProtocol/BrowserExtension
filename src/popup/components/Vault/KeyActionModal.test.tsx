// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@shared/rpc.ts', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('@shared/rpc.js', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
vi.mock('../../context/VaultContext', () => ({
  useVault: () => ({ exists: true, locked: false, checkState: vi.fn() }),
}))

import KeyActionModal from './KeyActionModal'

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  rpc.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

function type(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
    input,
    value,
  )
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('KeyActionModal', () => {
  it('says the password was changed when the worker changed it', async () => {
    rpc.mockImplementation(async (method: string) =>
      method === 'vault_changePassword' ? { ok: true } : false,
    )
    await act(async () => {
      root.render(<KeyActionModal action="changePassword" onClose={() => {}} />)
    })
    const [current, next, confirm] = [...host.querySelectorAll('input')]
    await act(async () => {
      type(current, 'old-password')
      type(next, 'new-password')
      type(confirm, 'new-password')
    })
    const buttons = [...host.querySelectorAll('button')]
    await act(async () => buttons[buttons.length - 1].click())
    expect(rpc).toHaveBeenCalledWith('vault_changePassword', {
      currentPassword: 'old-password',
      newPassword: 'new-password',
    })
    expect(host.textContent).toContain('key.passwordChanged')
    expect(host.textContent).not.toContain('key.failedChangePassword')
  })

  it('says so when the key cannot be shown', async () => {
    rpc.mockRejectedValue(new Error('no seed'))
    await act(async () => {
      root.render(<KeyActionModal action="seed" onClose={() => {}} />)
    })
    const reveal = [...host.querySelectorAll('button')].find(
      (button) => button.textContent === 'key.revealKey',
    )
    await act(async () => reveal!.click())
    expect(host.textContent).toContain('key.failedExport')
  })
})
