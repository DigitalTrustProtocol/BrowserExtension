/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../../../public/locales/en.json'

vi.mock('@lib/i18n.js', () => ({
  t: (key: string) => (en as Record<string, string>)[key] ?? key,
}))

const { default: PanelFrame, PanelBar } = await import('./PanelFrame')

describe('PanelFrame', () => {
  let host: HTMLDivElement
  let root: Root
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })
  const order = (...texts: string[]): boolean => {
    const at = texts.map((text) => host.textContent!.indexOf(text))
    return at.every((place, index) => place >= 0 && (index === 0 || place > at[index - 1]!))
  }

  it('shows what it is, then the card, then the answer with Path and Graph', () => {
    const onPath = vi.fn()
    act(() =>
      root.render(
        <PanelFrame
          kind="signer"
          label="Ada"
          bar={<PanelBar history={undefined} demoMode />}
          answer={{ text: 'Trusted by you', resolution: 'trusted', popup: 'Why' }}
          onPath={onPath}
          onGraph={() => undefined}
        >
          <p>The card</p>
        </PanelFrame>,
      ),
    )
    expect(order('Demo', 'Nostr user', 'The card', 'Trusted by you', 'Path', 'Graph')).toBe(true)
    const pill = host.querySelector('[aria-describedby]')!
    expect(document.getElementById(pill.getAttribute('aria-describedby')!)?.textContent).toBe('Why')
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Path')!.click())
    expect(onPath).toHaveBeenCalledOnce()
  })

  it('has no Path and Graph where there are none', () => {
    act(() =>
      root.render(
        <PanelFrame kind="binding" label="Pair" bar={null} answer={{ text: 'Not connected' }}>
          <p>The pair</p>
        </PanelFrame>,
      ),
    )
    expect(order('Binding', 'The pair', 'Not connected')).toBe(true)
    expect(host.querySelector('button')).toBeNull()
    expect(host.querySelector('[aria-describedby]')).toBeNull()
  })
})
