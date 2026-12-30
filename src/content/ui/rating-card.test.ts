/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_API_VERSION } from '../../shared/contracts'
import type { RatingClaimEvidence, RatingQueryResult } from '../../graph'
import { resetContentI18nForTests } from '../i18n'
import { ratingStore } from '../rating-store'
import { trustDescriptor } from '../trust-helpers'
import { descriptorKey } from '../trust-store'
import type { Target } from '../types'
import { destroyPopover, popoverAnchor } from './popover'
import { attachRatingCard } from './rating-card'
import { openRatingPopover } from './rating-popover'
import { REST_CARD_CLOSE_MS, REST_CARD_OPEN_MS } from './rest-card'
import { createRatingStar } from './star'

const target: Target = {
  type: 'post',
  id: '2080659774136291424',
  url: 'https://x.com/i/web/status/2080659774136291424',
  handle: 'nasa',
  twitterId: '11348282',
}
const descriptor = trustDescriptor(target)!

function seed(claims: Partial<RatingClaimEvidence>[], own = false): void {
  const all = claims.map((claim, n) => ({
    eventId: `rating-${n}`,
    author: String(n + 1).repeat(64),
    subject: descriptor.subject,
    context: '',
    score: 20,
    labels: [],
    content: '',
    createdAt: n,
    distance: 1,
    ...claim,
  }))
  ratingStore.seed([
    {
      key: descriptorKey(descriptor),
      descriptor,
      result: {
        subject: descriptor.subject,
        context: '',
        claims: all,
        averageScore: all.length
          ? all.reduce((sum, claim) => sum + claim.score, 0) / all.length
          : null,
        claimCount: all.length,
        degree: own ? 1 : all.length ? 2 : 0,
        ...(own ? { own: all[0] } : {}),
        sourceEventIds: [],
        paths: [],
        computedAt: 0,
        graphVersion: 1,
        followTrustRed: 25,
        followTrustThreshold: 75,
      } as RatingQueryResult,
    },
  ])
}

const card = () =>
  document
    .querySelector('[data-attentionx-popover]')
    ?.shadowRoot?.querySelector<HTMLElement>('.card')

function setup() {
  const onOpenPanel = vi.fn()
  const star = createRatingStar({ title: 'Rate', hoverCard: true, onClick: () => undefined })
  document.body.append(star.host)
  const rest = attachRatingCard(star.host, { target: () => target, onOpenPanel })
  const fire = (type: string) =>
    star.host.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse' }))
  const open = () => {
    fire('pointerenter')
    vi.advanceTimersByTime(REST_CARD_OPEN_MS)
  }
  return { star, rest, fire, open, onOpenPanel }
}

beforeEach(() => {
  resetContentI18nForTests()
  vi.useFakeTimers()
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: vi.fn(async () => ({ ok: true, version: BACKGROUND_API_VERSION, data: {} })),
    },
  })
})

afterEach(() => {
  destroyPopover()
  document.body.replaceChildren()
  ratingStore.invalidateAll()
  ratingStore.prune()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('attachRatingCard', () => {
  it('shows the rating and the notes, with nothing to fill in', () => {
    seed([{ labels: ['misleading'], content: 'An old photo.' }, { score: 0 }])
    setup().open()
    expect(card()?.querySelector('.pill')?.textContent).toMatch(/^Rated 0[.,]5 ★ · 2°$/)
    expect(card()?.querySelector('.count')?.textContent).toBe('2 ratings')
    expect(card()?.querySelector('.ax-says-note')?.textContent).toBe('An old photo.')
    expect(card()?.querySelector('textarea, .star-btn, [data-claim]')).toBeNull()
  })

  it('opens nothing on a post that nobody rated', () => {
    seed([])
    setup().open()
    expect(card()).toBeFalsy()
  })

  it('says so when the rating is yours', () => {
    seed([{ content: 'My own words.' }], true)
    setup().open()
    expect(card()?.querySelector('.pill')?.textContent).toBe('Rated by you 1 ★')
    expect(card()?.querySelector('.ax-says-name')?.textContent).toBe('You')
  })

  it('gives way to the window to rate, which stays when the pointer leaves', () => {
    seed([{ content: 'An old photo.' }])
    const { star, rest, fire, open } = setup()
    open()
    const controls = star.host.shadowRoot!.querySelector<HTMLElement>('.controls')!
    rest.close()
    openRatingPopover({ target, anchor: controls })
    expect(card()?.querySelector('textarea')).toBeTruthy()
    fire('pointerleave')
    vi.advanceTimersByTime(REST_CARD_CLOSE_MS * 2)
    expect(popoverAnchor()).toBe(controls)
  })

  it('opens the panel from the corner and closes', () => {
    seed([{}])
    const { open, onOpenPanel } = setup()
    open()
    card()?.querySelector<HTMLButtonElement>('.open-panel')?.click()
    expect(onOpenPanel).toHaveBeenCalledTimes(1)
    expect(popoverAnchor()).toBeUndefined()
  })
})

describe('the window to rate a post', () => {
  const openWindow = () => {
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor, title: 'This new battery charges' })
  }

  it('has the notes of the others above your own rating', () => {
    seed([{ content: 'An old photo.' }])
    openWindow()
    const note = card()!.querySelector('.ax-says-note')!
    const field = card()!.querySelector('textarea')!
    expect(note.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card()?.querySelector('.yours')?.textContent).toBe(
      'Your ratingThis new battery charges',
    )
  })

  it('keeps the title while nobody has rated', () => {
    seed([])
    openWindow()
    expect(card()?.querySelector('.title')?.textContent).toBe('This new battery charges')
    expect(card()?.querySelector('.ax-says, .yours')).toBeNull()
  })

  it('does not list your own note, which is in the field', () => {
    seed([{ content: 'My own words.' }], true)
    openWindow()
    expect(card()?.querySelector('.ax-says-note')).toBeNull()
    expect(card()?.querySelector('textarea')?.value).toBe('My own words.')
  })
})
