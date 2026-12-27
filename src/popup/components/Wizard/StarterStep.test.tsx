// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import type { ExtensionRequest } from '../../../shared/contracts'

vi.mock('@lib/i18n.js', () => ({ t: (key: string) => key }))

import StarterStep from './StarterStep'

const ADA = 'ab'.repeat(32)
const BEA = 'user:id:22'
const accounts = [
  { twitterId: '11', npub: npubFromPubkey(ADA)!, name: 'Ada', handle: 'ada' },
  { twitterId: '22', name: 'Bea', handle: 'bea', picture: 'https://pbs.twimg.com/b.jpg' },
]

describe('StarterStep', () => {
  let host: HTMLDivElement
  let root: Root
  let log: string[]
  let failing: boolean
  const onNext = vi.fn()

  beforeEach(async () => {
    ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
    log = []
    failing = false
    onNext.mockReset()
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async (request: ExtensionRequest) => {
          if (request.type !== 'PUBLISH_TRUST_STATEMENT') return { ok: true, data: {} }
          if (failing) return { ok: false, error: 'no link' }
          log.push(`${request.subject.type}:${request.subject.value}=${request.value}`)
          return { ok: true, data: {} }
        },
      },
    })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () =>
      root.render(
        <StarterStep
          accounts={accounts}
          onBeforeTrust={async () => void log.push('live')}
          onNext={onNext}
        />,
      ),
    )
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  const boxes = () => [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
  const button = () => host.querySelector('button')!
  const skip = () => host.querySelectorAll('button')[1]!
  const click = (element: HTMLElement) => act(async () => element.click())

  it('starts with everybody ticked, and trusts a key or else the X account', async () => {
    expect(boxes().map((box) => box.checked)).toEqual([true, true])
    expect(host.textContent).toContain('wizard.starterPublic')
    expect(host.querySelector('img')!.src).toBe('https://pbs.twimg.com/b.jpg')
    await click(button())
    expect(log).toEqual(['live', `p:${ADA}=1`, `i:${BEA}=1`])
    expect(onNext).toHaveBeenCalledOnce()
  })

  it('leaves out whoever is unticked', async () => {
    await click(boxes()[0]!)
    await click(button())
    expect(log).toEqual(['live', `i:${BEA}=1`])
  })

  it('can be skipped with everybody still ticked, and publishes nothing', async () => {
    expect(skip().textContent).toBe('wizard.starterSkip')
    await click(skip())
    expect(log).toEqual([])
    expect(onNext).toHaveBeenCalledOnce()
  })

  it('has nothing to trust when nobody is ticked', async () => {
    for (const box of boxes()) await click(box)
    expect(button().disabled).toBe(true)
    expect(skip().disabled).toBe(false)
  })

  it('says when the choice was not saved, and does not lock the user in', async () => {
    failing = true
    await click(button())
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('no link')
    expect(onNext).not.toHaveBeenCalled()
    await click(skip())
    expect(onNext).toHaveBeenCalledOnce()
  })
})
