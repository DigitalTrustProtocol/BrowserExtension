/** @vitest-environment happy-dom */
import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

let changed: () => void = () => undefined
vi.mock('@lib/i18n.js', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key}:${Object.values(params).join(',')}` : key,
}))
vi.mock('../../../shared/state-topics', () => ({
  subscribeStateTopic: (_topic: string, listener: () => void) => {
    changed = listener
    return () => undefined
  },
}))

import { NetworkSettlingNotice } from './NetworkSettlingNotice'

afterEach(() => vi.useRealTimers())

it('shows while new people are read, and goes away when the network is complete', async () => {
  vi.useFakeTimers()
  let settling: boolean | undefined = true
  chrome.runtime.sendMessage = (async () => ({
    ok: true,
    version: 1,
    data: { people: 12, ...(settling ? { settling } : {}) },
  })) as unknown as typeof chrome.runtime.sendMessage
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<NetworkSettlingNotice />))
  expect(host.textContent).toBe('panel.networkSettling:12')
  settling = undefined
  await act(async () => {
    changed()
    await vi.advanceTimersByTimeAsync(1_000)
  })
  expect(host.textContent).toBe('')
  await act(async () => root.unmount())
})
