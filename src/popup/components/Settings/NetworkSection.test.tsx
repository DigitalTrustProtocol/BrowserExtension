/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import en from '../../../../public/locales/en.json'

let relays = ''
const saved = vi.fn()
vi.mock('@lib/i18n.js', () => ({
  t: (key: string) => (en as Record<string, string>)[key] ?? key,
}))
vi.mock('@shared/rpc.ts', () => ({ rpc: async () => [], rpcNotify: () => undefined }))
vi.mock('@shared/browser.ts', () => {
  const area = (get: () => object) => ({
    get: async () => get(),
    set: async (values: { relays?: string }) => void (values.relays && saved(values.relays)),
    remove: async () => undefined,
  })
  return {
    default: {
      storage: {
        sync: area(() => ({ relays })),
        local: area(() => ({})),
        onChanged: { addListener: () => undefined, removeListener: () => undefined },
      },
    },
  }
})

const { default: NetworkSection } = await import('./NetworkSection')

let host: HTMLElement
let root: Root
async function show(list: string): Promise<void> {
  relays = list
  await act(async () => root.render(<NetworkSection />))
}
async function type(value: string): Promise<void> {
  const input = host.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const warning = () => host.querySelector('[role="alert"]')?.textContent
const add = async () =>
  act(async () =>
    [...host.querySelectorAll('button')].find((button) => button.textContent === en['common.add'])!.click(),
  )

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  saved.mockClear()
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

it('warns while an unencrypted address is typed, and still takes it', async () => {
  await show('wss://relay.example')
  expect(warning()).toBeUndefined()
  await type('wss://other.example')
  expect(warning()).toBeUndefined()
  await type('ws://192.168.1.20:7777')
  expect(warning()).toBe(en['network.notEncryptedWarning'])
  await add()
  expect(saved).toHaveBeenLastCalledWith('ws://192.168.1.20:7777,wss://relay.example')
  // As long as it is in use.
  expect(warning()).toBe(en['network.notEncryptedWarning'])
  expect(host.textContent).toContain(en['network.notEncrypted'])
})

it('is calm about a relay on this computer, which no network sees', async () => {
  await show('wss://relay.example,ws://localhost:7777')
  expect(warning()).toBeUndefined()
  expect(host.textContent).toContain(en['network.notEncryptedLocal'])
})

it('offers the list to others only when it has a relay they can use', async () => {
  await show('ws://192.168.1.20:7777')
  expect(host.textContent).not.toContain(en['network.publishList'])
  await act(async () => root.unmount())
  root = createRoot(host)
  await show('ws://192.168.1.20:7777,wss://relay.example')
  expect(host.textContent).toContain(en['network.publishList'])
})

it('says nothing about encrypted relays', async () => {
  await show('wss://relay.example')
  expect(host.textContent).not.toContain(en['network.notEncrypted'])
})
