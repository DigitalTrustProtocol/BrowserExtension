/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const rpc = vi.fn()
vi.mock('@shared/rpc.ts', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
import CredentialLoginStep from './CredentialLoginStep'

let host: HTMLDivElement
let root: Root
let knownHere: boolean
const sent = () => rpc.mock.calls.map(([method]) => method).filter((m) => m !== 'onboarding_credentialProbe')
const type = (id: string, value: string) =>
  act(async () => {
    const input = host.querySelector<HTMLInputElement>(`#credential-${id}`)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
const submit = () =>
  act(async () =>
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  )
const start = async () => {
  await act(async () => root.render(<CredentialLoginStep onSuccess={() => undefined} />))
  await type('email', 'someone@example.com')
  await type('password', 'long-enough-1')
  await type('pin', '1234')
}

beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  knownHere = false
  rpc.mockReset()
  rpc.mockImplementation(async (method: string) =>
    method === 'onboarding_credentialProbe' ? { hasChecksums: knownHere, count: 0 } : { ok: true },
  )
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(async () => act(async () => root.unmount()))

it('creates nothing until the password and the PIN are typed the same twice', async () => {
  await start()
  await type('password-again', 'long-enough-2')
  await type('pin-again', '1234')
  await submit()
  expect(host.querySelector('[role="alert"]')!.textContent).toBe('key.passwordsNoMatch')

  await type('password-again', 'long-enough-1')
  await type('pin-again', '1243')
  await submit()
  expect(host.querySelector('[role="alert"]')!.textContent).toBe('wizard.credentialPinNoMatch')
  expect(sent()).toEqual([])

  await type('pin-again', '1234')
  await submit()
  expect(sent()).toEqual(['onboarding_credentialCreate'])
})

it('asks once to log in', async () => {
  knownHere = true
  await start()
  expect(host.querySelector('#credential-password-again')).toBeNull()
  expect(host.querySelector('#credential-pin-again')).toBeNull()
  await submit()
  expect(sent()).toEqual(['onboarding_credentialLogin'])
})
