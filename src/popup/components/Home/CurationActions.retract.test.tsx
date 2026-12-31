/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '../../../../public/locales/en.json'
import type { RatingQueryResult } from '../../../graph'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string) => (en as Record<string, string>)[key] ?? key,
}))
vi.mock('../../context/AccountContext', () => ({
  useAccount: () => ({ active: null, activeXTwitterId: null }),
}))
vi.mock('../../context/ViewerContext', () => ({
  useViewer: () => ({ viewer: null }),
}))

const { default: CurationActions } = await import('./CurationActions')

afterEach(() => vi.unstubAllGlobals())

describe('changing the stars in the panel', () => {
  it('drops a label that no longer fits, and shows that at once', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    let labels: string[] | undefined
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: (request: { type: string; labels?: string[] }) => {
          if (request.type !== 'PUBLISH_RATING_STATEMENT') return Promise.resolve({ ok: true, data: {} })
          labels = request.labels
          return new Promise(() => undefined)
        },
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    })
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    const own = { eventId: 'own', score: 0, labels: ['spam', 'from-another-app'], content: '' }
    await act(async () => {
      root.render(
        <CurationActions
          panel="post"
          subject={{ type: 'i', value: 'post:id:1' }}
          trust={null}
          rating={{ own } as unknown as RatingQueryResult}
          onChanged={() => undefined}
          onOpenSigner={() => undefined}
        />,
      )
    })
    await act(async () => host.querySelector('button')!.click())
    const spam = () => document.querySelector(`[aria-label^="${en['content.rating.labelSpam']}"]`)
    expect(spam()!.getAttribute('aria-pressed')).toBe('true')
    const stars = document.querySelectorAll<HTMLButtonElement>(
      `[aria-label="${en['content.rating.stars']}"] button`,
    )
    await act(async () => stars[4]!.click())
    expect(labels).toEqual(['from-another-app'])
    expect(spam()!.getAttribute('aria-pressed')).toBe('false')
    await act(async () => root.unmount())
    host.remove()
  })
})

describe('what the windows of the panel say about who can see it', () => {
  it.each([
    ['avatar', 'user:id:1', 'production', true],
    ['avatar', 'user:id:1', 'demo', false],
    ['post', 'post:id:1', 'production', true],
    ['post', 'post:id:1', 'demo', false],
  ] as const)('%s %s in %s', async (panel, value, mode, everyone) => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async () => ({ ok: true, data: { mode } }),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    })
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <CurationActions
          panel={panel}
          subject={{ type: 'i', value }}
          trust={null}
          rating={null}
          onChanged={() => undefined}
          onOpenSigner={() => undefined}
        />,
      ),
    )
    await act(async () => host.querySelector('button')!.click())
    const text = document.body.textContent ?? ''
    expect(text.includes('Everyone can see this.')).toBe(everyone)
    expect(text.includes('Demo mode')).toBe(!everyone)
    await act(async () => root.unmount())
    host.remove()
  })
})

describe('retracting a rating from the panel', () => {
  it('does not send the saved note as the reason', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const sent: Array<{ type: string; content?: string }> = []
    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: async (request: { type: string }) => {
          sent.push(request)
          return { ok: true, data: {} }
        },
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    })
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <CurationActions
          panel="post"
          subject={{ type: 'i', value: 'post:id:1' }}
          trust={null}
          rating={
            {
              own: { eventId: 'own', score: 80, labels: [], content: 'Old note' },
            } as unknown as RatingQueryResult
          }
          onChanged={() => undefined}
          onOpenSigner={() => undefined}
        />,
      )
    })
    const retract = [...host.querySelectorAll('button')].find(
      (button) =>
        button.getAttribute('aria-label') === en['content.rating.clear'],
    )
    await act(async () => retract?.click())
    const cancel = sent.find(({ type }) => type === 'CANCEL_RATING_STATEMENT')
    expect(cancel).toBeDefined()
    expect(cancel).not.toHaveProperty('content')
    await act(async () => root.unmount())
    host.remove()
  })
})
