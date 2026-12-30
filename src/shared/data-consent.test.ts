import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DATA_CONSENT_KEY, giveDataConsent, hasDataConsent, onDataConsent } from './data-consent'

type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void
let stored: Record<string, unknown>
let listeners: Set<Listener>

beforeEach(() => {
  stored = {}
  listeners = new Set()
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (key: string) => (key in stored ? { [key]: stored[key] } : {}),
        set: async (row: Record<string, unknown>) => {
          Object.assign(stored, row)
          for (const listener of [...listeners]) {
            listener({ [DATA_CONSENT_KEY]: { newValue: row[DATA_CONSENT_KEY] } }, 'local')
          }
        },
      },
      onChanged: {
        addListener: (listener: Listener) => void listeners.add(listener),
        removeListener: (listener: Listener) => void listeners.delete(listener),
      },
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

it('starts nothing before the user agrees, and once after that', async () => {
  const run = vi.fn()
  onDataConsent(run)
  await settle()
  expect(run).not.toHaveBeenCalled()
  await giveDataConsent(5)
  expect(run).toHaveBeenCalledOnce()
  await settle()
  expect(run).toHaveBeenCalledOnce()
  expect(listeners.size).toBe(0)
})

it('starts at once for a user who agreed before, and asks again for a newer version', async () => {
  await giveDataConsent(5)
  await giveDataConsent(9)
  expect(stored[DATA_CONSENT_KEY]).toEqual({ version: 1, at: 5 })
  const run = vi.fn()
  onDataConsent(run)
  await settle()
  expect(run).toHaveBeenCalledOnce()
  stored[DATA_CONSENT_KEY] = { version: 0, at: 5 }
  expect(await hasDataConsent()).toBe(false)
})
