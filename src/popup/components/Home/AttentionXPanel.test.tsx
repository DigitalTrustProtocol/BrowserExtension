/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  APP_MODE_STORAGE_KEY,
  BACKGROUND_API_VERSION,
  type AppMode,
  type OperatorXBindingRow,
} from '../../../shared/contracts'
import {
  SAVED_KEYS_KEY,
  type OperatorBindingCompleteness,
} from '../../../shared/operator-binding-status.ts'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string) => key,
}))

const cssProxy = new Proxy({}, { get: (_target, prop) => String(prop) })
vi.mock('./AttentionXPanel.module.css', () => ({ default: cssProxy }))
vi.mock('@components/Button/Button.module.css', () => ({ default: cssProxy }))
vi.mock('@components/Card/Card.module.css', () => ({ default: cssProxy }))
vi.mock('@components/SectionLabel/SectionLabel.module.css', () => ({
  default: cssProxy,
}))

const incompleteCompleteness: OperatorBindingCompleteness = {
  bound: true,
  bioOk: false,
  bioMismatch: false,
  selfBindOk: false,
  backupOk: false,
  complete: false,
}

const completeCompleteness: OperatorBindingCompleteness = {
  bound: true,
  bioOk: true,
  bioMismatch: false,
  selfBindOk: true,
  backupOk: true,
  complete: true,
}

const sessionState: { snapshot: { appMode: AppMode } } = {
  snapshot: { appMode: 'production' },
}

const accountState: {
  operatorBindings: OperatorXBindingRow[]
  accounts: Array<{
    id: string
    pubkey?: string
    readOnly?: boolean
    type?: string
  }>
} = {
  operatorBindings: [],
  accounts: [],
}

vi.mock('../../context/PanelSessionContext', () => ({
  usePanelSession: () => sessionState,
}))

vi.mock('../../context/AccountContext', () => ({
  useAccount: () => accountState,
}))

vi.mock('../../context/VaultContext', () => ({
  useVault: () => ({ exists: true, locked: false }),
}))
vi.mock('../Vault/RecoveryFileSave.module.css', () => ({ default: cssProxy }))
vi.mock('@components/Input/Input.module.css', () => ({ default: cssProxy }))

type MockRpc = {
  mode: AppMode
  demoEvents: number
  trustEvents: number
  xIdentities: number
}

const rpc: MockRpc = {
  mode: 'production',
  demoEvents: 12,
  trustEvents: 7,
  xIdentities: 4,
}

function signedInBinding(
  completeness: OperatorBindingCompleteness,
): OperatorXBindingRow {
  return {
    twitterId: '44196397',
    handle: 'elonmusk',
    signedIn: true,
    completeness,
  }
}

function mockResponse(type: string | undefined): unknown {
  switch (type) {
    case 'GET_APP_MODE':
      return { mode: rpc.mode }
    case 'GET_DEMO_WOT_STATUS':
      return { eventCount: rpc.demoEvents }
    case 'GET_STATE':
      return {
        hasIdentity: true,
        vaultLocked: false,
        cachedEventCount: rpc.trustEvents,
        relays: [],
      }
    case 'GET_COCKPIT_STATE':
      return {
        generatedAt: 0,
        storage: {
          stores: { avatars: rpc.xIdentities },
          eventsByKind: { '37909': rpc.trustEvents },
          outboxByStatus: { pending: 9 },
        },
      }
    case 'QUERY_TRUST_BATCH':
      return {
        graphVersion: 1,
        results: {
          '44196397': { degree: 1, connected: true },
          '13298072': { degree: 3, connected: true },
          '34743251': { degree: 2, connected: true },
        },
      }
    default:
      return {}
  }
}

type StorageListener = Parameters<
  typeof chrome.storage.onChanged.addListener
>[0]

/** The storage mock keeps values but tells nobody about them. */
function storageListeners(): StorageListener[] {
  const list: StorageListener[] = []
  vi.spyOn(chrome.storage.onChanged, 'addListener').mockImplementation(
    (listener) => {
      list.push(listener)
    },
  )
  return list
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('AttentionXPanel', () => {
  let root: Root
  let host: HTMLDivElement
  let onOpenIdentity: ReturnType<typeof vi.fn<() => void>>
  let sendMessage: ReturnType<
    typeof vi.fn<(request: { type?: string }) => Promise<unknown>>
  >

  beforeEach(() => {
    rpc.mode = 'production'
    rpc.demoEvents = 12
    rpc.trustEvents = 7
    rpc.xIdentities = 4
    sessionState.snapshot = { appMode: 'production' }
    accountState.operatorBindings = [signedInBinding(incompleteCompleteness)]
    accountState.accounts = []
    onOpenIdentity = vi.fn(() => undefined)
    host = document.createElement('div')
    document.body.replaceChildren(host)
    root = createRoot(host)
    sendMessage = vi.fn(async (request: { type?: string }) => {
      return {
        ok: true,
        version: BACKGROUND_API_VERSION,
        data: mockResponse(request.type),
      }
    })
    chrome.runtime.sendMessage =
      sendMessage as unknown as typeof chrome.runtime.sendMessage
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    document.body.replaceChildren()
  })

  async function renderPanel() {
    const { default: AttentionXPanel } = await import('./AttentionXPanel')
    await act(async () => {
      root.render(
        createElement(AttentionXPanel, { onOpenIdentity }),
      )
    })
    await flush()
  }

  it('shows Live/Demo controls and sparse Live stats without degree or identity tools', async () => {
    await renderPanel()

    expect(host.textContent).not.toContain('panel.modeServer')
    expect(host.textContent).toContain('panel.modeLive')
    expect(host.textContent).toContain('panel.modeDemo')
    expect(host.textContent).toContain('panel.modeHintLive')
    expect(host.textContent).toContain('panel.liveTrustData')
    expect(host.textContent).toContain('panel.trustStatements')
    expect(host.textContent).toContain('panel.xIdentities')
    expect(host.textContent).toContain('7')
    expect(host.textContent).toContain('4')
    expect(host.querySelectorAll('input[type="range"]')).toHaveLength(0)
    expect(host.textContent).not.toContain('Check for bio')
    expect(host.textContent).not.toContain('Update Profile')
    expect(host.textContent).not.toContain('Sync relays')
    expect(host.textContent).not.toContain('Identity links')
    expect(host.textContent).not.toContain('Outbox pending')
    expect(host.textContent).not.toContain('Elon')
    expect(host.textContent).not.toContain('SpaceX')
    expect(
      host.querySelector('[title="panel.modeTitleLive"]'),
    ).not.toBeNull()
    expect(
      host.querySelector('[title="panel.modeTitleDemo"]'),
    ).not.toBeNull()
  })

  it('shows Complete setup when Live binding is incomplete', async () => {
    await renderPanel()

    expect(host.textContent).toContain('account.completeSetup')
    expect(host.textContent).toContain('account.completeSetupHint')
    const button = [...host.querySelectorAll('button')].find((el) =>
      el.textContent?.includes('account.completeSetup'),
    )
    expect(button).toBeDefined()
    await act(async () => {
      button?.click()
    })
    expect(onOpenIdentity).toHaveBeenCalledTimes(1)
  })

  it('hides Complete setup when Live binding is complete', async () => {
    accountState.operatorBindings = [signedInBinding(completeCompleteness)]
    await renderPanel()

    expect(host.textContent).not.toContain('account.completeSetup')
    expect(host.textContent).toContain('panel.modeLive')
  })

  it('reminds about the recovery file until the key is saved', async () => {
    const listeners = storageListeners()
    const pubkey = 'a'.repeat(64)
    accountState.operatorBindings = [
      signedInBinding({ ...completeCompleteness, backupOk: false, complete: false }),
    ]
    accountState.accounts = [{ id: 'a', pubkey, type: 'generated' }]
    await renderPanel()
    expect(host.textContent).toContain('recovery.reminder')
    expect(host.textContent).not.toContain('account.completeSetup')

    await act(async () => {
      for (const tell of listeners) {
        tell({ [SAVED_KEYS_KEY]: { newValue: [pubkey] } }, 'local')
      }
    })
    expect(host.textContent).not.toContain('recovery.reminder')
  })

  it('does not remind about a watch-only key', async () => {
    accountState.accounts = [
      { id: 'a', pubkey: 'b'.repeat(64), type: 'npub', readOnly: true },
    ]
    await renderPanel()
    expect(host.textContent).not.toContain('recovery.reminder')
  })

  it('shows Demo stats and hides Complete setup in Demo', async () => {
    rpc.mode = 'demo'
    sessionState.snapshot = { appMode: 'demo' }
    await renderPanel()

    expect(host.textContent).toContain('panel.modeHintDemo')
    expect(host.textContent).toContain('panel.demoBanner')
    expect(host.textContent).toContain('panel.demoTrustData')
    expect(host.textContent).toContain('panel.demoEvents')
    expect(host.textContent).toContain('12')
    expect(host.textContent).toContain('4')
    expect(host.textContent).not.toContain('account.completeSetup')
    expect(host.textContent).not.toContain('panel.trustStatements')
    expect(host.querySelectorAll('input[type="range"]')).toHaveLength(0)
    expect(host.textContent).not.toContain('Elon')
    expect(host.textContent).not.toContain('Tesla')
    expect(host.textContent).not.toContain('SpaceX')
    expect(
      host.querySelector('[title="panel.modeTitleDemo"]'),
    ).not.toBeNull()
  })
  it('shows Server only to somebody who is in that mode', async () => {
    rpc.mode = 'server'
    sessionState.snapshot = { appMode: 'server' }
    await renderPanel()
    expect(host.textContent).toContain('panel.modeServer')
    expect(host.textContent).toContain('panel.modeLive')
  })

  it('counts trust in Live again when it changes, once for many changes', async () => {
    const heard: Array<(message: unknown) => void> = []
    vi.spyOn(chrome.runtime.onMessage, 'addListener').mockImplementation(
      (listener) => void heard.push(listener as (message: unknown) => void),
    )
    const count = () =>
      [...host.querySelectorAll('dl > div')]
        .find((row) => row.textContent?.includes('panel.trustStatements'))
        ?.querySelector('dd')?.textContent
    rpc.trustEvents = 0
    await renderPanel()
    expect(count()).toBe('0')

    vi.useFakeTimers()
    const asked = () => sendMessage.mock.calls.filter(([request]) => request.type === 'GET_STATE').length
    const before = asked()
    rpc.trustEvents = 1
    for (let n = 0; n < 20; n += 1) heard.forEach((tell) => tell({ type: 'TRUST_GRAPH_UPDATED' }))
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_100)))
    vi.useRealTimers()
    expect(count()).toBe('1')
    expect(asked()).toBe(before + 1)
  })

  it('counts the demo data again when Demo starts elsewhere, and as it grows', async () => {
    const stored = storageListeners()
    const heard: Array<(message: unknown) => void> = []
    vi.spyOn(chrome.runtime.onMessage, 'addListener').mockImplementation(
      (listener) => void heard.push(listener as (message: unknown) => void),
    )
    const events = () =>
      [...host.querySelectorAll('dl > div')]
        .find((row) => row.textContent?.includes('panel.demoEvents'))
        ?.querySelector('dd')?.textContent
    rpc.demoEvents = 0
    await renderPanel()
    expect(events()).toBeUndefined()

    // Onboarding switches to Demo while this page is already open behind it.
    rpc.mode = 'demo'
    rpc.demoEvents = 321
    await act(async () => {
      for (const listener of stored) {
        listener({ [APP_MODE_STORAGE_KEY]: { newValue: 'demo' } }, 'local')
      }
    })
    await flush()
    expect(events()).toBe('321')

    rpc.demoEvents = 400
    await act(async () => {
      for (const listener of heard) listener({ type: 'TRUST_GRAPH_UPDATED' })
    })
    await flush()
    expect(events()).toBe('400')
  })
})
