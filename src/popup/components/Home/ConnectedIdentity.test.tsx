/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TRUST_GRAPH_UPDATED_MESSAGE } from '../../../shared/trust-graph-updated'

vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))
vi.mock('../../context/ViewerContext', () => ({ useViewer: () => ({ viewer: null }) }))
import { ConnectedOnNostr, ConnectedOnX } from './ConnectedIdentity'

let listeners: ((message: unknown) => void)[]
let asked: string[]
beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  listeners = []
  asked = []
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: async (request: { type: string }) => {
        asked.push(request.type)
        return { ok: true, data: { pairs: [], avatars: [], identityLink: '' } }
      },
      onMessage: {
        addListener: (listener: (message: unknown) => void) => listeners.push(listener),
        removeListener: () => undefined,
      },
    },
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('asks again who belongs to whom after new statements, once for many', async () => {
  const root = createRoot(document.createElement('div'))
  const user = { type: 'i' as const, value: 'user:id:1' }
  const key = { type: 'p' as const, value: 'a'.repeat(64) }
  await act(async () =>
    root.render(
      <>
        <ConnectedOnNostr subject={user} onOpenBinding={() => undefined} />
        <ConnectedOnX subject={key} onOpenAvatar={() => undefined} />
      </>,
    ),
  )
  expect(asked.sort()).toEqual(['QUERY_BINDING', 'QUERY_SIGNER_BINDINGS'])
  asked = []
  await act(async () => {
    for (let count = 0; count < 5; count += 1) {
      for (const listener of listeners) listener({ type: TRUST_GRAPH_UPDATED_MESSAGE })
    }
    await vi.advanceTimersByTimeAsync(1_000)
  })
  expect(asked.sort()).toEqual(['QUERY_BINDING', 'QUERY_SIGNER_BINDINGS'])
  await act(async () => root.unmount())
})
