/** @vitest-environment happy-dom */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetContentI18nForTests } from '../i18n'
import { createTrustScoreLabel } from './score'

beforeAll(() => {
  resetContentI18nForTests()
})

beforeEach(() => {
  document.body.replaceChildren()
  resetContentI18nForTests()
})

describe('createTrustScoreLabel', () => {
  it('opens Notes from the visible trust detail text', () => {
    const openPath = vi.fn()
    const label = createTrustScoreLabel()
    label.setOnOpenPath(openPath)
    label.set('Trusted · 2°', 'trust')
    document.body.append(label.host)

    const button = label.host.shadowRoot?.querySelector('button')
    expect(button?.textContent).toBe('Trusted · 2°')
    expect(button?.getAttribute('aria-label')).toContain('Open in the panel')

    button?.click()
    expect(openPath).toHaveBeenCalledOnce()
  })

  it('opens Notes from a host click (document hit target is often the host)', () => {
    const openPath = vi.fn()
    const label = createTrustScoreLabel()
    label.setOnOpenPath(openPath)
    label.set('Trusted · 2°', 'trust')
    document.body.append(label.host)

    label.host.click()
    expect(openPath).toHaveBeenCalledOnce()

    label.destroy()
  })

  it('opens Notes on pointerdown so X cannot swallow the first click', () => {
    const openPath = vi.fn()
    const label = createTrustScoreLabel()
    label.setOnOpenPath(openPath)
    label.set('Trusted · 2°', 'trust')
    document.body.append(label.host)

    label.host.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0 }),
    )
    expect(openPath).toHaveBeenCalledOnce()
    label.host.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(openPath).toHaveBeenCalledOnce()

    label.destroy()
  })

  it('keeps the same text node when the trust label does not change', () => {
    const label = createTrustScoreLabel()
    label.set('Trusted · 2°', 'trust')
    const button = label.host.shadowRoot?.querySelector('button')
    const text = button?.firstChild
    label.set('Trusted · 2°', 'trust')
    expect(button?.firstChild).toBe(text)
    expect(button?.textContent).toBe('Trusted · 2°')
    label.set('Trusted · 3°', 'trust')
    expect(button?.textContent).toBe('Trusted · 3°')
    label.destroy()
  })

  it('is a pill that is lower than a line of X (20px) in lists', () => {
    for (const [options, height] of [
      [{ compact: true }, 18],
      [{ rail: true }, 16],
    ] as const) {
      const label = createTrustScoreLabel(options)
      expect(label.host.style.maxHeight).toBe(`${height}px`)
      const style = label.host.shadowRoot?.querySelector('style')?.textContent ?? ''
      expect(style).toContain(`height: ${height}px`)
      expect(style).toContain('border-radius: 999px')
      label.destroy()
    }
  })

  it('has a color for each tone, and answers to the mouse', () => {
    for (const options of [{ compact: true }, { rail: true }, {}] as const) {
      const label = createTrustScoreLabel(options)
      const style = label.host.shadowRoot?.querySelector('style')?.textContent ?? ''
      for (const tone of ['trust', 'question', 'misleading']) {
        expect(style).toContain(`:host(.tone-${tone}) .score { color:`)
      }
      expect(style).toContain('.score:hover')
      expect(label.host.style.textDecoration).toBe('none')
      label.destroy()
    }
  })
})
