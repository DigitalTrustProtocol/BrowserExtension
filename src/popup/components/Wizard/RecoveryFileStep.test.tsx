// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@shared/rpc.ts', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))

import RecoveryFileStep from './RecoveryFileStep'

let host: HTMLDivElement
let root: Root
const onRestored = vi.fn()

beforeEach(async () => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  rpc.mockReset()
  onRestored.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<RecoveryFileStep onRestored={onRestored} />))
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

async function choose(text: string): Promise<void> {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [new File([text], 'keys.json')],
  })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('RecoveryFileStep', () => {
  it('opens a file without a password in one step', async () => {
    rpc.mockResolvedValue({ ok: true, restored: 1, alreadyHere: 0, account: { id: 'a' } })
    await choose('{}')
    expect(rpc).toHaveBeenCalledWith('onboarding_openRecoveryFile', { text: '{}' })
    expect(onRestored).toHaveBeenCalledWith({ id: 'a' })
    expect(host.querySelector('input[type="password"]')).toBeNull()
  })

  it('asks for the password of a protected file, then opens it', async () => {
    rpc.mockResolvedValueOnce({ ok: false, reason: 'password' })
    await choose('{}')
    const input = host.querySelector<HTMLInputElement>('input[type="password"]')!
    rpc.mockResolvedValueOnce({ ok: true, restored: 1, alreadyHere: 0, account: null })
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(input, 'secret')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      host
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(rpc).toHaveBeenLastCalledWith('onboarding_openRecoveryFile', {
      text: '{}',
      password: 'secret',
    })
    expect(onRestored).toHaveBeenCalledTimes(1)
  })

  it('says why a file did not help', async () => {
    rpc.mockResolvedValueOnce({ ok: false, reason: 'unreadable' })
    await choose('x')
    expect(host.textContent).toContain('recovery.unreadable')
    rpc.mockResolvedValueOnce({ ok: true, restored: 0, alreadyHere: 1, account: null })
    await choose('{}')
    expect(host.textContent).toContain('recovery.alreadyHere')
    expect(host.textContent).not.toContain('recovery.unreadable')
    expect(onRestored).not.toHaveBeenCalled()
  })
})
