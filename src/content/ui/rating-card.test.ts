/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_API_VERSION } from '../../shared/contracts'
import type { RatingClaimEvidence, RatingQueryResult } from '../../graph'
import * as appMode from '../app-mode'
import { resetContentI18nForTests } from '../i18n'
import { forgetOthers } from '../others'
import { ratingStore } from '../rating-store'
import { trustDescriptor } from '../trust-helpers'
import { descriptorKey } from '../trust-store'
import type { Target } from '../types'
import { destroyPopover, popoverAnchor } from './popover'
import { attachRatingCard } from './rating-card'
import { openRatingPopover } from './rating-popover'
import { REST_CARD_CLOSE_MS, REST_CARD_OPEN_MS, REST_CARD_PREPARE_MS } from './rest-card'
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

let others: object | undefined
const questions = () =>
  vi.mocked(chrome.runtime.sendMessage).mock.calls.filter(
    ([request]) => (request as { type?: string }).type === 'QUERY_OTHERS',
  ).length
const note = (n: number, content: string, distance = 1) => ({
  eventId: `other-${n}`,
  author: String(n).repeat(64),
  distance,
  createdAt: n,
  content,
  labels: [],
  score: 20,
})

beforeEach(() => {
  others = undefined
  forgetOthers()
  resetContentI18nForTests()
  vi.useFakeTimers()
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: vi.fn(async (request: { type: string }) => ({
        ok: true,
        version: BACKGROUND_API_VERSION,
        data: request.type === 'QUERY_OTHERS' ? others : {},
      })),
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

  it('says in Demo, and only there, that it is made up', () => {
    seed([{ content: 'Lorem ipsum.' }])
    const live = setup()
    live.open()
    expect(card()?.textContent).not.toContain('made up')
    destroyPopover()
    const mode = vi.spyOn(appMode, 'isDemoMode').mockReturnValue(true)
    setup().open()
    expect(card()?.querySelector('.demo')?.textContent).toBe('Demo: made up. Nobody really said this.')
    mode.mockRestore()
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

  it('still has the notes of others after your own rating', async () => {
    seed([{ content: 'My own words.' }], true)
    others = { more: true, others: [note(7, 'An old photo.'), note(8, 'Half of the quote.', 2)] }
    setup().open()
    await vi.advanceTimersByTimeAsync(0)
    const rows = [...card()!.querySelectorAll('.ax-says-row')].map((row) => row.textContent)
    expect(rows[0]).toMatch(/^You1.*My own words\.$/)
    expect(rows[1]).toMatch(/1°.*An old photo\.$/)
    expect(rows[2]).toMatch(/2°.*Half of the quote\.$/)
    expect(card()?.querySelector('.ax-says-all')).toBeTruthy()
    expect(card()?.querySelector('.pill')?.textContent).toBe('Rated by you 1 ★')
  })

  it('asks once, when the pointer stays, and again after a change', async () => {
    seed([{ content: 'An old photo.' }])
    others = { more: false, others: [note(7, 'An old photo.')] }
    const { fire, open } = setup()
    fire('pointerenter')
    await vi.advanceTimersByTimeAsync(REST_CARD_PREPARE_MS - 1)
    fire('pointerleave')
    await vi.advanceTimersByTimeAsync(REST_CARD_CLOSE_MS * 2)
    expect(questions()).toBe(0)
    open()
    await vi.advanceTimersByTimeAsync(0)
    fire('pointerleave')
    await vi.advanceTimersByTimeAsync(REST_CARD_CLOSE_MS * 2)
    open()
    expect(questions()).toBe(1)
    fire('pointerleave')
    await vi.advanceTimersByTimeAsync(REST_CARD_CLOSE_MS * 2)
    forgetOthers()
    expect(questions()).toBe(1) // Nothing is open.
    open()
    expect(questions()).toBe(2)
  })

  it('asks nothing about a post that nobody rated', async () => {
    seed([])
    setup().open()
    await vi.advanceTimersByTimeAsync(0)
    expect(questions()).toBe(0)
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

  it('stays when a person is opened in the panel, and follows what the user changes there', () => {
    const mira = { author: '5'.repeat(64), content: 'An old photo.' }
    const jonas = { author: '6'.repeat(64), content: 'I was there.' }
    seed([mira, jonas])
    const { fire, open } = setup()
    open()
    const notes = () => [...(card()?.querySelectorAll('.ax-says-note') ?? [])].map((el) => el.textContent)
    expect(notes()).toEqual(['I was there.', 'An old photo.'])
    card()!.querySelector<HTMLElement>('.ax-says-name')!.click()
    fire('pointerleave')
    vi.advanceTimersByTime(REST_CARD_CLOSE_MS * 5)
    window.dispatchEvent(new Event('resize'))
    expect(notes()).toHaveLength(2)
    seed([mira]) // The user has distrusted Jonas.
    expect(notes()).toEqual(['An old photo.'])
    seed([]) // And Mira. Nobody is left to show.
    expect(popoverAnchor()).toBeUndefined()
  })

  it('drops who is not trusted any more, also when your own rating keeps the score as it is', async () => {
    seed([{ content: 'My own words.' }], true)
    others = { more: false, others: [note(7, 'An old photo.'), note(8, 'I was there.')] }
    setup().open()
    await vi.advanceTimersByTimeAsync(0)
    const notes = () => [...card()!.querySelectorAll('.ax-says-note')].map((el) => el.textContent)
    expect(notes()).toEqual(['My own words.', 'An old photo.', 'I was there.'])
    others = { more: false, others: [note(8, 'I was there.')] }
    forgetOthers()
    await vi.advanceTimersByTimeAsync(0)
    expect(notes()).toEqual(['My own words.', 'I was there.'])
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

  it('has the notes of the others also when you change your rating', async () => {
    seed([{ content: 'My own words.' }], true)
    others = { more: false, others: [note(7, 'An old photo.')] }
    openWindow()
    await vi.advanceTimersByTimeAsync(0)
    expect([...card()!.querySelectorAll('.ax-says-note')].map((el) => el.textContent)).toEqual(['An old photo.'])
    expect(card()?.querySelector<HTMLElement>('.divider')?.hidden).toBe(false)
    expect(card()?.querySelector('textarea')?.value).toBe('My own words.')
  })

  it('does not list your own note, which is in the field', () => {
    seed([{ content: 'My own words.' }], true)
    openWindow()
    expect(card()?.querySelector('.ax-says-note')).toBeNull()
    expect(card()?.querySelector('textarea')?.value).toBe('My own words.')
  })
})
