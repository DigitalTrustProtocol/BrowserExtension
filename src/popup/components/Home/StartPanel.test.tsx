// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const language = vi.hoisted(() => ({ chosen: true }))
vi.mock('@shared/rpc.ts', () => ({ rpc: (...args: unknown[]) => rpc(...args) }))
vi.mock('@lib/i18n.js', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key} ${Object.values(params).join(' ')}` : key,
  isLanguageChosen: () => language.chosen,
}))
vi.mock('./AttentionXPanel', () => ({ default: () => null }))
vi.mock('../../context/AccountContext', () => ({ useAccount: () => ({}) }))
vi.mock('../Wizard/LangStep', () => ({
  default: ({ onSelect }: { onSelect: () => void }) => (
    <button onClick={onSelect}>language</button>
  ),
}))

import { StartPanel } from './HomeTab'
import WizardOverlay from '../Wizard/WizardOverlay'

let host: HTMLDivElement
let root: Root
const onStart = vi.fn()

const button = (text: string) =>
  [...host.querySelectorAll('button')].find((row) =>
    row.textContent?.includes(text),
  )
const click = (text: string) => act(async () => button(text)!.click())
const render = () =>
  act(async () => root.render(<StartPanel xHandle="alex" onStart={onStart} />))

beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  language.chosen = true
  rpc.mockReset()
  onStart.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('StartPanel', () => {
  it('offers a new key, an existing key, and the demo', async () => {
    await render()
    expect(host.textContent).toContain('start.linked @alex')
    await click('start.create')
    await click('start.haveKey')
    expect(onStart.mock.calls).toEqual([['easy'], ['haveKey']])
  })

  it('asks for the language first on a new computer', async () => {
    language.chosen = false
    await render()
    expect(button('start.create')).toBeUndefined()
    await click('language')
    expect(button('start.create')).toBeDefined()
  })

  it('opens the demo without a key and says so when that fails', async () => {
    const send = vi
      .spyOn(chrome.runtime, 'sendMessage')
      .mockResolvedValue({ ok: false, error: 'no room' } as never)
    await render()
    await click('start.tryDemo')
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'SET_APP_MODE', mode: 'demo' }),
    )
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('no room')
    expect(button('start.create')!.disabled).toBe(false)
  })
})

describe('WizardOverlay from the start screen', () => {
  const open = (start: 'easy' | 'haveKey') =>
    act(async () => {
      root.render(<WizardOverlay visible canClose start={start} />)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

  it('makes the key without another question', async () => {
    language.chosen = false
    rpc.mockImplementation(async (method: string) =>
      method === 'onboarding_easyProbe'
        ? { hasLocalVault: false, syncBlob: null, conflict: 'none' }
        : method === 'onboarding_easyCreate'
          ? { account: { type: 'generated', pubkey: 'a'.repeat(64) } }
          : {},
    )
    await open('easy')
    await vi.waitFor(() => expect(host.textContent).toContain('wizard.yourAllSet'))
    expect(
      rpc.mock.calls.filter(([method]) => method === 'onboarding_easyCreate'),
    ).toHaveLength(1)
  })

  it('shows only ways to bring a key back', async () => {
    rpc.mockResolvedValue({})
    await open('haveKey')
    expect(button('recovery.have')).toBeDefined()
    expect(button('wizard.importKeyBackup')).toBeDefined()
    expect(button('wizard.useBrowserAccount')).toBeUndefined()
    expect(rpc).not.toHaveBeenCalledWith('onboarding_easyCreate')
  })
})
