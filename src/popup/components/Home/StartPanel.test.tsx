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

vi.mock('../../../shared/starter-accounts', async (original) => {
  const { npubFromPubkey } = await import('../../../identity/x-identity-row')
  return {
    ...(await original<object>()),
    STARTER_ACCOUNTS: [
      { twitterId: '11', npub: npubFromPubkey('ab'.repeat(32))!, name: 'Ada', handle: 'ada' },
    ],
  }
})

import { ConsentPanel, StartPanel } from './HomeTab'
import WizardOverlay from '../Wizard/WizardOverlay'
import { shouldAskStarters } from '../../starter-pending'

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
  it('offers a new key and an existing key, and nothing else', async () => {
    await render()
    expect(host.textContent).toContain('start.linked @alex')
    await click('start.create')
    await click('start.haveKey')
    expect(onStart.mock.calls).toEqual([['easy'], ['haveKey']])
    expect(host.querySelectorAll('button')).toHaveLength(2)
  })

  it('asks for the language first on a new computer', async () => {
    language.chosen = false
    await render()
    expect(button('start.create')).toBeUndefined()
    await click('language')
    expect(button('start.create')).toBeDefined()
  })
})

describe('ConsentPanel', () => {
  const set = vi.fn(async (_row: object) => undefined)
  const onAgreed = vi.fn()
  const show = (hasKeys: boolean) =>
    act(async () => root.render(<ConsentPanel hasKeys={hasKeys} onAgreed={onAgreed} />))
  beforeEach(() => {
    set.mockClear()
    onAgreed.mockClear()
    vi.stubGlobal('chrome', { storage: { local: { get: async () => ({}), set } } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('stores the yes and what comes next, in one click', async () => {
    await show(false)
    expect(host.textContent).toContain('start.reads')
    expect(host.textContent).toContain('start.live')
    expect(host.querySelector('a')?.href).toContain('privacy.html')
    expect(set).not.toHaveBeenCalled()
    await click('start.agreeCreate')
    expect(set).toHaveBeenCalledWith({
      dataConsent: { version: 1, at: expect.any(Number) },
    })
    expect(onAgreed).toHaveBeenCalledExactlyOnceWith('easy')
    expect(button('start.agreeCreate')!.disabled).toBe(true)
  })

  it('says what to do when X does not tell who is signed in', async () => {
    vi.useFakeTimers()
    try {
      await show(false)
      await click('start.agreeHaveKey')
      await act(async () => void vi.advanceTimersByTime(6_000))
      expect(host.textContent).toContain('account.missingXId')
    } finally {
      vi.useRealTimers()
    }
  })

  it('only asks to agree when the user has a key already', async () => {
    await show(true)
    expect(button('start.agreeCreate')).toBeUndefined()
    await click('start.agree')
    expect(set).toHaveBeenCalledOnce()
    expect(onAgreed).toHaveBeenCalledExactlyOnceWith(null)
  })
})

describe('WizardOverlay from the start screen', () => {
  const onComplete = vi.fn()
  const onClose = vi.fn()
  let sent: Array<{ type: string; mode?: string; subject?: { value: string } }>
  let mode: string
  let refuse: string
  let seeding: Promise<void>
  let stored: Record<string, unknown>

  const show = (props: Partial<Parameters<typeof WizardOverlay>[0]>) =>
    act(async () => {
      root.render(
        <WizardOverlay
          visible
          canClose
          askMode
          offerStarters
          onComplete={onComplete}
          onClose={onClose}
          {...props}
        />,
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  const open = (start: 'easy' | 'haveKey' | 'mode') => show({ start })
  const reads = (text: string) =>
    vi.waitFor(() => expect(host.textContent).toContain(text))

  beforeEach(() => {
    onComplete.mockReset()
    onClose.mockReset()
    sent = []
    mode = 'production'
    refuse = ''
    seeding = Promise.resolve()
    stored = {}
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async (request: (typeof sent)[number]) => {
          sent.push(request)
          if (request.type === refuse) return { ok: false, error: 'no room' }
          if (request.type === 'SET_APP_MODE') {
            await seeding
            mode = request.mode!
          }
          return { ok: true, data: { mode } }
        },
      },
      storage: {
        local: {
          get: async () => ({ ...stored }),
          set: async (row: object) => void Object.assign(stored, row),
          remove: async (key: string) => void delete stored[key],
        },
        onChanged: { addListener: () => {}, removeListener: () => {} },
      },
    })
    rpc.mockImplementation(async (method: string) =>
      method === 'onboarding_easyProbe'
        ? { hasLocalVault: false, syncBlob: null, conflict: 'none' }
        : method === 'onboarding_easyCreate'
          ? { account: { type: 'generated', pubkey: 'a'.repeat(64) } }
          : {},
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('goes from the key to Live to the people, and is then done', async () => {
    language.chosen = false
    await open('easy')
    await reads('wizard.modeQuestion')
    expect(
      rpc.mock.calls.filter(([method]) => method === 'onboarding_easyCreate'),
    ).toHaveLength(1)
    // The new key is here now. It must not turn this into "Add account".
    await show({ start: 'easy', hasAccounts: true })
    await click('panel.modeLive')
    await reads('wizard.starterQuestion')
    expect(await shouldAskStarters()).toBe(true)
    expect(onComplete).not.toHaveBeenCalled()
    await click('wizard.starterTrust')
    await vi.waitFor(() => expect(onComplete).toHaveBeenCalledOnce())
    expect(
      sent.flatMap((row) => (row.subject ? [`${row.type} ${row.subject.value}`] : [])),
    ).toEqual([`PUBLISH_TRUST_STATEMENT ${'ab'.repeat(32)}`])
    expect(await shouldAskStarters()).toBe(false)
    expect(host.textContent).not.toContain('wizard.yourAllSet')
  })

  it('is done after Live while there is nobody to offer', async () => {
    await show({ start: 'easy', offerStarters: false })
    await reads('wizard.modeQuestion')
    await click('panel.modeLive')
    await vi.waitFor(() => expect(onComplete).toHaveBeenCalledOnce())
    expect(host.textContent).not.toContain('wizard.starterQuestion')
    expect(await shouldAskStarters()).toBe(false) // Nor later
  })

  it('ends in Demo, and asks for people once the user is Live', async () => {
    await open('easy')
    await reads('wizard.modeQuestion')
    let built = () => {}
    seeding = new Promise((resolve) => (built = resolve))
    await click('panel.modeDemo')
    const going = host.querySelector('[role="status"]')?.textContent
    expect(going).toContain('panel.switchingDemo')
    expect(going).toContain('panel.modeStepMakeDemo')
    expect(onComplete).not.toHaveBeenCalled()
    built()
    await vi.waitFor(() => expect(onComplete).toHaveBeenCalledOnce())
    expect(mode).toBe('demo')
    expect(await shouldAskStarters()).toBe(false)
    mode = 'production'
    expect(await shouldAskStarters()).toBe(true)
  })

  it('stays on the question when the mode could not be set', async () => {
    refuse = 'SET_APP_MODE'
    await open('easy')
    await reads('wizard.modeQuestion')
    await click('panel.modeDemo')
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('no room')
    expect(button('panel.modeLive')!.disabled).toBe(false)
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('asks Live or Demo again after the panel was closed, and has no way around it', async () => {
    await open('mode')
    await reads('wizard.modeQuestion')
    expect(host.querySelectorAll('button')).toHaveLength(2)
    await click('panel.modeLive')
    await vi.waitFor(() => expect(onComplete).toHaveBeenCalledOnce())
    expect(rpc).not.toHaveBeenCalledWith('onboarding_easyCreate')
  })

  it('takes closing the question about people as an answer', async () => {
    await open('easy')
    await reads('wizard.modeQuestion')
    await click('panel.modeLive')
    await reads('wizard.starterQuestion')
    expect(await shouldAskStarters()).toBe(true)
    await act(async () => host.querySelectorAll('button')[0]!.click())
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(await shouldAskStarters()).toBe(false)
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
