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
