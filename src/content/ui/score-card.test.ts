/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetContentI18nForTests } from '../i18n'
import { trustStore } from '../trust-store'
import { closePopover, destroyPopover, openPopover } from './popover'
import { profileTargetForHandle } from './profile-target'
import { REST_CARD_CLOSE_MS, REST_CARD_OPEN_MS } from './rest-card'
import { attachScoreCard } from './score-card'

const card = () =>
  document
    .querySelector('[data-attentionx-popover]')
    ?.shadowRoot?.querySelector<HTMLElement>('[data-attentionx-hovercard]')

function setup(onTrust = vi.fn()) {
  const anchor = document.createElement('span')
  document.body.append(anchor)
  const hover = attachScoreCard(anchor, {
    target: () => profileTargetForHandle('nasa', '11348282'),
    onTrust,
  })
  const fire = (el: Element, type: string, pointerType = 'mouse') =>
    el.dispatchEvent(new PointerEvent(type, { pointerType }))
  return { anchor, hover, onTrust, fire }
}

beforeEach(() => {
  resetContentI18nForTests()
  vi.useFakeTimers()
})

afterEach(() => {
  destroyPopover()
  document.body.replaceChildren()
  trustStore.invalidateAll()
  vi.useRealTimers()
})

describe('attachScoreCard', () => {
  it('opens the score board after a short rest on the text', () => {
    const { anchor, fire } = setup()
    fire(anchor, 'pointerenter')
    expect(card()).toBeFalsy()
    vi.advanceTimersByTime(REST_CARD_OPEN_MS)
    expect(card()?.querySelector('.ax-scoreboard')).toBeTruthy()
  })

  it('does not open for a pointer passing by, or for touch', () => {
    const { anchor, fire } = setup()
    fire(anchor, 'pointerenter')
    fire(anchor, 'pointerleave')
    fire(anchor, 'pointerenter', 'touch')
    vi.advanceTimersByTime(REST_CARD_OPEN_MS * 2)
    expect(card()).toBeFalsy()
  })

  it('stays open while the pointer is on the card, then closes', () => {
    const { anchor, fire } = setup()
    fire(anchor, 'pointerenter')
    vi.advanceTimersByTime(REST_CARD_OPEN_MS)
    const container = card()!.parentElement!
    fire(anchor, 'pointerleave')
    fire(container, 'pointerenter')
    vi.advanceTimersByTime(REST_CARD_CLOSE_MS * 2)
    expect(card()).toBeTruthy()
    fire(container, 'pointerleave')
    vi.advanceTimersByTime(REST_CARD_CLOSE_MS)
    expect(card()).toBeFalsy()
  })

  it('closes and hands over when Trust is pressed', () => {
    const { anchor, fire, onTrust } = setup()
    fire(anchor, 'pointerenter')
    vi.advanceTimersByTime(REST_CARD_OPEN_MS)
    card()!.querySelector<HTMLButtonElement>('.ax-open-dialog')!.click()
    expect(onTrust).toHaveBeenCalledTimes(1)
    expect(card()).toBeFalsy()
  })

  it('leaves another open popover alone', () => {
    const { anchor, fire } = setup()
    const star = document.createElement('span')
    document.body.append(star)
    const closed = vi.fn()
    openPopover(star, () => closed)
    fire(anchor, 'pointerenter')
    vi.advanceTimersByTime(REST_CARD_OPEN_MS)
    fire(anchor, 'pointerleave')
    vi.advanceTimersByTime(REST_CARD_CLOSE_MS)
    expect(card()).toBeFalsy()
    expect(closed).not.toHaveBeenCalled()
    closePopover()
  })

  it('cancels a pending card when the post goes away', () => {
    const { anchor, fire, hover } = setup()
    fire(anchor, 'pointerenter')
    hover.destroy()
    vi.advanceTimersByTime(REST_CARD_OPEN_MS)
    expect(card()).toBeFalsy()
  })
})
