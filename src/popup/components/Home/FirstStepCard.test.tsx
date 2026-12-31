/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../../../public/locales/en.json'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string) => (en as Record<string, string>)[key] ?? key,
}))
let changed: () => void = () => undefined
vi.mock('../../../shared/state-topics', () => ({
  subscribeStateTopic: (_topic: string, listener: () => void) => {
    changed = listener
    return () => undefined
  },
}))
const { FirstStepCard, useFirstStep } = await import('./FirstStepCard')
const { firstStepOf, NETWORK_WAIT_MS } = await import('./first-step')

const NOW = Date.UTC(2026, 11, 31, 12)
let statements: Array<{ value: number; createdAt: number }>
let people: number
let host: HTMLElement
let root: Root
const says = (value: number, secondsAgo = 0) => ({ value, createdAt: NOW / 1_000 - secondsAgo })
function Probe({ pubkey }: { pubkey?: string }) {
  const step = useFirstStep(pubkey)
  return step ? <FirstStepCard step={step} /> : null
}
const show = async (pubkey: string | undefined = 'a'.repeat(64)) => {
  await act(async () => root.render(<Probe {...(pubkey ? { pubkey } : {})} />))
}
const after = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers({ now: NOW })
  statements = []
  people = 0
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: async ({ type }: { type: string }) => ({
        ok: true,
        data: type === 'GET_NETWORK_SIZE' ? { people } : { statements },
      }),
    },
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('firstStepOf', () => {
  it('waits before it says that nobody is there', () => {
    expect(firstStepOf({ trusted: 0, newestAt: 0, people: 0 }, NOW)).toBe('trust')
    expect(firstStepOf({ trusted: 1, newestAt: NOW - 5_000, people: 0 }, NOW)).toBeUndefined()
    expect(firstStepOf({ trusted: 1, newestAt: NOW - NETWORK_WAIT_MS, people: 0 }, NOW)).toBe('wait')
    expect(firstStepOf({ trusted: 1, newestAt: NOW - NETWORK_WAIT_MS, people: 1 }, NOW)).toBeUndefined()
  })
})

describe('the first step in Live', () => {
  it('tells a new user to trust somebody, and shows the button to look for', async () => {
    await show()
    expect(host.textContent).toContain(en['firstStep.trustTitle'])
    expect(host.textContent).not.toContain('{icon}')
    expect(host.querySelector('svg')).not.toBeNull()
  })

  it('goes with the first trust, and explains the silence when it lasts', async () => {
    await show()
    statements = [says(1)]
    changed()
    await after(400)
    expect(host.textContent).toBe('')
    await after(NETWORK_WAIT_MS)
    expect(host.textContent).toContain(en['firstStep.waitTitle'])
    // Somebody they trust has connected.
    people = 1
    changed()
    await after(400)
    expect(host.textContent).toBe('')
  })

  it('does not count distrust, or trust that was taken back', async () => {
    statements = [says(-1, 900), says(0, 900)]
    await show()
    expect(host.textContent).toContain(en['firstStep.trustTitle'])
  })

  it('says nothing to somebody with a network, or before the key is known', async () => {
    statements = [says(1, 86_400)]
    people = 12
    await show()
    expect(host.textContent).toBe('')
    statements = []
    await act(async () => root.render(<Probe />))
    expect(host.textContent).toBe('')
  })
})
