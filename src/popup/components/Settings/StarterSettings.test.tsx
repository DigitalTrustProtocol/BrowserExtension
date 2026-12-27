// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import type { ExtensionRequest } from '../../../shared/contracts'

vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))

import StarterSettings from './StarterSettings'

const ADA = 'ab'.repeat(32)
const BEA = 'user:id:22'
const accounts = [
  { twitterId: '11', npub: npubFromPubkey(ADA)!, name: 'Ada', handle: 'ada' },
  { twitterId: '22', name: 'Bea', handle: 'bea', picture: 'https://pbs.twimg.com/b.jpg' },
]

describe('StarterSettings', () => {
  let host: HTMLDivElement
  let root: Root
  let log: string[]
  let failing: boolean

  beforeEach(() => {
    ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
    log = []
    failing = false
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async (request: ExtensionRequest) => {
          if (request.type === 'QUERY_TRUST') {
            const value = request.subject.value === ADA ? 1 : -1
            return { ok: true, data: { direct: { value } } }
          }
          if (
            request.type !== 'PUBLISH_TRUST_STATEMENT' &&
            request.type !== 'CANCEL_TRUST_STATEMENT'
          ) {
            return { ok: true, data: {} }
          }
          if (failing) return { ok: false, error: 'no link' }
          log.push(`${request.type} ${request.subject.value}`)
          return { ok: true, data: {} }
        },
      },
    })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  const render = (props: Partial<Parameters<typeof StarterSettings>[0]> = {}) =>
    act(async () =>
      root.render(<StarterSettings demo={false} accounts={accounts} {...props} />),
    )
  const boxes = () => [
    ...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ]
  const ticks = () => boxes().map((box) => box.checked)

  it('ticks whom the user trusts now, not whom Attention suggests', async () => {
    await render()
    expect(ticks()).toEqual([true, false])
    expect(log).toEqual([])
  })

  it('gives trust with a tick and takes it back without one', async () => {
    await render()
    await act(async () => boxes()[1]!.click())
    await act(async () => boxes()[0]!.click())
    expect(log).toEqual([
      `PUBLISH_TRUST_STATEMENT ${BEA}`,
      `CANCEL_TRUST_STATEMENT ${ADA}`,
    ])
    expect(ticks()).toEqual([false, true])
  })

  it('keeps the tick as it was when nothing was saved', async () => {
    failing = true
    await render()
    await act(async () => boxes()[0]!.click())
    expect(ticks()).toEqual([true, false])
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('no link')
  })

  it('offers no ticks in Demo, and nothing at all without a list', async () => {
    await render({ demo: true })
    expect(boxes()).toEqual([])
    expect(host.textContent).toContain('settings.graph.startersDemo')
    await render({ accounts: [] })
    expect(host.textContent).toBe('')
  })
})
