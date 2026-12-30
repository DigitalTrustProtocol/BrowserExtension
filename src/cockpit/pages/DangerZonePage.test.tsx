/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${Object.values(params)}` : key),
}))
import DangerZonePage from './DangerZonePage'

let host: HTMLDivElement
let root: Root
let items: { anyPublished: boolean }[]
const text = () => host.querySelector('[role="alert"]')?.textContent
const show = () => act(async () => root.render(<DangerZonePage />))
const pick = (mode: string) =>
  act(async () => host.querySelector<HTMLInputElement>(`input[value="${mode}"]`)!.click())

beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  chrome.runtime.sendMessage = (async (message: { type: string }) =>
    message.type === 'GET_OUTBOX'
      ? { ok: true, data: { generatedAt: 1, items } }
      : { ok: true }) as unknown as typeof chrome.runtime.sendMessage
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(async () => act(async () => root.unmount()))

it('says how many statements only this browser has, when everything is deleted', async () => {
  items = [{ anyPublished: false }, { anyPublished: true }, { anyPublished: false }]
  await show()
  expect(text()).toBe('security.unsentLost 2')
  await pick('keys')
  expect(text()).toBeUndefined()
  await pick('cache')
  expect(text()).toBeUndefined()
})

it('counts one in the singular, and says nothing when all were sent', async () => {
  items = [{ anyPublished: false }]
  await show()
  expect(text()).toBe('security.unsentLostOne 1')
  // Sent in the meantime.
  items = [{ anyPublished: true }]
  await pick('keys')
  await pick('all')
  expect(text()).toBeUndefined()
})
