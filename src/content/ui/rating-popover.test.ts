/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_API_VERSION } from '../../shared/contracts'
import type { RatingQueryResult } from '../../graph'
import { resetContentI18nForTests } from '../i18n'
import { ratingStore } from '../rating-store'
import { descriptorKey } from '../trust-store'
import { trustDescriptor } from '../trust-helpers'
import type { Target } from '../types'
import { destroyPopover } from './popover'
import { openRatingPopover } from './rating-popover'
import { RATING_QUICK_CLAIMS } from './rating-claims'

const target: Target = {
  type: 'post',
  id: '2080659774136291424',
  url: 'https://x.com/i/web/status/2080659774136291424',
  handle: 'nasa',
  twitterId: '11348282',
}

function descriptor() {
  const next = trustDescriptor(target)
  if (!next) throw new Error('expected post descriptor')
  return next
}

function emptyResult(): RatingQueryResult {
  const { subject } = descriptor()
  return {
    subject,
    context: '',
    claims: [],
    averageScore: null,
    claimCount: 0,
    degree: 0,
    sourceEventIds: [],
    computedAt: 0,
    graphVersion: 1,
    paths: [],
    followTrustRed: 25,
    followTrustThreshold: 75,
  }
}

function ownResult(): RatingQueryResult {
  const { subject } = descriptor()
  const own = {
    eventId: 'own-rating',
    author: 'root',
    subject,
    context: '',
    score: 80,
    labels: ['genuine'],
    content: '',
    createdAt: 1,
    distance: 0,
  }
  return {
    subject,
    context: '',
    claims: [own],
    averageScore: 80,
    claimCount: 1,
    degree: 1,
    own,
    sourceEventIds: ['own-rating'],
    computedAt: 0,
    graphVersion: 1,
    paths: [],
    followTrustRed: 25,
    followTrustThreshold: 75,
  }
}

function seed(result: RatingQueryResult): void {
  const next = descriptor()
  ratingStore.seed([
    {
      key: descriptorKey(next),
      descriptor: next,
      result,
    },
  ])
}

function panel(): HTMLElement {
  const host = document.querySelector('[data-attentionx-popover]')
  const el = host?.shadowRoot?.querySelector('.panel')
  if (!(el instanceof HTMLElement)) throw new Error('expected popover panel')
  return el
}

function shell(): HTMLElement {
  const host = document.querySelector('[data-attentionx-popover]')
  const el = host?.shadowRoot?.querySelector('.shell')
  if (!(el instanceof HTMLElement)) throw new Error('expected popover shell')
  return el
}

let sendMessage: ReturnType<typeof vi.fn>

beforeEach(() => {
  resetContentI18nForTests()
  document.body.replaceChildren()
  sendMessage = vi.fn(async () => ({
    ok: true,
    version: BACKGROUND_API_VERSION,
    data: {
      eventId: 'evt',
      deliveredTo: 0,
      attemptedRelays: 0,
      localOnly: true,
      graphVersion: 2,
      results: {},
    },
  }))
  vi.stubGlobal('chrome', {
    runtime: { sendMessage },
  })
})

afterEach(() => {
  destroyPopover()
  ratingStore.invalidateAll()
  ratingStore.prune()
  vi.unstubAllGlobals()
})

describe('openRatingPopover claims', () => {
  it('shows balanced good and bad claims with star numbers', () => {
    seed(emptyResult())
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })

    const good = [...panel().querySelectorAll('.claim-group.good .claim-btn')]
    const bad = [...panel().querySelectorAll('.claim-group.bad .claim-btn')]
    expect(good).toHaveLength(3)
    expect(bad).toHaveLength(3)
    expect(panel().querySelector('.claim-cancel')).toBeNull()

    const ids = [...panel().querySelectorAll<HTMLButtonElement>('[data-claim]')].map(
      (btn) => btn.dataset.claim,
    )
    expect(ids).toEqual(RATING_QUICK_CLAIMS.map((claim) => claim.id))

    const stars = [...panel().querySelectorAll('.claim-stars')].map(
      (el) => el.textContent,
    )
    expect(stars).toEqual(['5★', '4★', '3★', '2★', '1★', '0★'])

    const tones = [...panel().querySelectorAll<HTMLButtonElement>('[data-claim]')].map(
      (btn) => [...btn.classList].find((name) => name.startsWith('tone-')),
    )
    expect(tones).toEqual([
      'tone-trust',
      'tone-trust',
      'tone-question',
      'tone-question',
      'tone-misleading',
      'tone-misleading',
    ])
  })

  it('shows cancel only when the operator already rated this post', () => {
    seed(ownResult())
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    expect(panel().querySelector('.claim-cancel')?.textContent).toBe(
      'Retract my rating',
    )
    expect(panel().querySelector('.claim-cancel svg')).not.toBeNull()
  })

  it('shows the comment field above stars and an icon-only panel button', () => {
    seed(emptyResult())
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })

    const comment = panel().querySelector<HTMLTextAreaElement>('textarea.comment')
    const stars = panel().querySelector('.stars')
    expect(comment).not.toBeNull()
    expect(panel().querySelector('.comment-toggle')).toBeNull()
    expect(comment?.placeholder).toBe('Optional note (not a reply)')
    expect(stars).not.toBeNull()
    expect(
      comment &&
        stars &&
        Boolean(
          comment.compareDocumentPosition(stars) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ),
    ).toBe(true)

    const openPanel = panel().querySelector<HTMLButtonElement>('.open-panel')
    expect(openPanel?.getAttribute('aria-label')).toBe('Open in the panel')
    expect(openPanel?.title).toBe('Open in the panel')
    expect(openPanel?.textContent?.trim()).toBe('')
    expect(openPanel?.querySelector('svg')).not.toBeNull()
  })

  it('puts the focus in the comment, so typing does not reach X', () => {
    seed(emptyResult())
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    const host = document.querySelector('[data-attentionx-popover]')
    expect(host?.shadowRoot?.activeElement).toBe(
      host?.shadowRoot?.querySelector('textarea'),
    )
  })

  it('keeps a typed comment when rating chrome refreshes', () => {
    seed(emptyResult())
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    const comment = panel().querySelector<HTMLTextAreaElement>('textarea.comment')
    if (!comment) throw new Error('expected comment field')
    comment.value = 'Worth a closer look'
    seed(emptyResult())
    expect(panel().querySelector<HTMLTextAreaElement>('textarea.comment')?.value).toBe(
      'Worth a closer look',
    )
  })

  it('opens the Side Panel for the post from the panel icon', async () => {
    seed(emptyResult())
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    const openPanel = panel().querySelector<HTMLButtonElement>('.open-panel')
    expect(openPanel?.getAttribute('aria-label')).toBe('Open in the panel')
    openPanel?.click()
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'OPEN_SIDE_PANEL' }),
      )
    })
  })

  it('closes as soon as a claim is chosen and confirms after publish', async () => {
    seed(emptyResult())
    const onCommitted = vi.fn()
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor, onCommitted })

    panel().querySelector<HTMLButtonElement>('[data-claim="insightful"]')?.click()
    expect(shell().style.display).toBe('none')

    await vi.waitFor(() => {
      expect(onCommitted).toHaveBeenCalledTimes(1)
    })
  })

  it('reissues the current star score so the note can change', async () => {
    seed(ownResult())
    const onCommitted = vi.fn()
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor, onCommitted })
    const comment = panel().querySelector<HTMLTextAreaElement>('textarea.comment')
    if (!comment) throw new Error('expected comment field')
    comment.value = 'Updated reason'
    const stars = panel().querySelectorAll<HTMLButtonElement>('.star-btn')
    expect(stars).toHaveLength(5)
    expect(stars[3]?.disabled).toBe(false)
    expect(stars[3]?.getAttribute('aria-pressed')).toBe('true')
    stars[3]?.click()
    expect(shell().style.display).toBe('none')
    await vi.waitFor(() => {
      expect(onCommitted).toHaveBeenCalledTimes(1)
    })
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'PUBLISH_RATING_STATEMENT',
        score: '80',
        content: 'Updated reason',
        authorTwitterId: '11348282',
      }),
    )
  })

  it('reissues the current claim so the note can change', async () => {
    seed(ownResult())
    const onCommitted = vi.fn()
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor, onCommitted })
    const claim = panel().querySelector<HTMLButtonElement>(
      '[data-claim="genuine"]',
    )
    expect(claim?.disabled).toBe(false)
    expect(claim?.getAttribute('aria-pressed')).toBe('true')
    claim?.click()
    expect(shell().style.display).toBe('none')
    await vi.waitFor(() => {
      expect(onCommitted).toHaveBeenCalledTimes(1)
    })
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'PUBLISH_RATING_STATEMENT',
        score: '80',
        labels: ['genuine'],
      }),
    )
  })

  it('keeps the post star loading until publish finishes', async () => {
    seed(emptyResult())
    const key = descriptorKey(descriptor())
    let resolvePublish: (value: unknown) => void = () => {}
    sendMessage.mockImplementation(async (request: { type: string }) => {
      if (request.type === 'PUBLISH_RATING_STATEMENT') {
        return new Promise<unknown>((resolve) => {
          resolvePublish = resolve
        })
      }
      return {
        ok: true,
        version: BACKGROUND_API_VERSION,
        data: {
          graphVersion: 2,
          results: { [key]: emptyResult() },
        },
      }
    })
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })

    panel().querySelector<HTMLButtonElement>('[data-claim="insightful"]')?.click()
    expect(shell().style.display).toBe('none')
    expect(ratingStore.isLoading(key)).toBe(true)

    resolvePublish({
      ok: true,
      version: BACKGROUND_API_VERSION,
      data: {
        eventId: 'evt',
        deliveredTo: 0,
        attemptedRelays: 0,
        localOnly: true,
        graphVersion: 2,
      },
    })
    await vi.waitFor(() => {
      expect(ratingStore.isLoading(key)).toBe(false)
    })
  })

  const withNote = (content: string): RatingQueryResult => {
    const result = ownResult()
    return { ...result, own: { ...result.own!, content } }
  }
  const field = () => panel().querySelector<HTMLTextAreaElement>('textarea.comment')!

  it('shows the saved note when the own rating arrives after opening', async () => {
    const key = descriptorKey(descriptor())
    let answer: (value: unknown) => void = () => {}
    let asked = false
    sendMessage.mockImplementation((request: { type: string }) => {
      if (request.type !== 'QUERY_RATING_BATCH') return Promise.resolve(undefined)
      asked = true
      return new Promise((resolve) => void (answer = resolve))
    })
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    expect(field().value).toBe('')
    expect(panel().querySelector<HTMLButtonElement>('.star-btn')?.disabled).toBe(true)
    await vi.waitFor(() => expect(asked).toBe(true))
    answer({
      ok: true,
      version: BACKGROUND_API_VERSION,
      data: { graphVersion: 2, results: { [key]: withNote('Checked the source') } },
    })
    await vi.waitFor(() => expect(field().value).toBe('Checked the source'))
    expect(panel().querySelector<HTMLButtonElement>('.star-btn')?.disabled).toBe(false)
  })

  it('brings the typed note back when publishing fails, and keeps keys inside', async () => {
    seed(withNote('Old note'))
    sendMessage.mockImplementation(async () => ({
      ok: false,
      version: BACKGROUND_API_VERSION,
      error: 'no key',
    }))
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    field().value = 'New reason'

    const pageKeys = vi.fn()
    document.addEventListener('keydown', pageKeys)
    field().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'l', bubbles: true, composed: true }),
    )
    document.removeEventListener('keydown', pageKeys)
    expect(pageKeys).not.toHaveBeenCalled()

    panel().querySelectorAll<HTMLButtonElement>('.star-btn')[0]?.click()
    await vi.waitFor(() =>
      expect(panel().querySelector('.message')?.textContent).toBe('no key'),
    )
    expect(field().value).toBe('New reason')
  })

  it('keeps a typed note while the page scrolls, and rates the right post without its element', async () => {
    seed(withNote('Old note'))
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    field().value = 'New reason'
    // X takes posts out of the page that are far away.
    anchor.remove()
    window.dispatchEvent(new Event('scroll'))
    expect(shell().style.display).toBe('block')

    panel().querySelectorAll<HTMLButtonElement>('.star-btn')[4]?.click()
    expect(shell().style.display).toBe('none')
    await vi.waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'PUBLISH_RATING_STATEMENT',
          subject: descriptor().subject,
          score: '100',
          content: 'New reason',
        }),
      ),
    )
  })

  it('closes on scroll when the note is only the saved one', () => {
    seed(withNote('Old note'))
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    window.dispatchEvent(new Event('scroll'))
    expect(shell().style.display).toBe('none')
  })

  it('drops a label that no longer fits the stars, and shows it before the click', async () => {
    const result = ownResult()
    seed({ ...result, own: { ...result.own!, score: 0, labels: ['spam', 'from-another-app'] } })
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    const spam = () => panel().querySelector('[data-claim="spam"]')?.getAttribute('aria-pressed')
    const five = panel().querySelectorAll<HTMLButtonElement>('.star-btn')[4]!
    expect(spam()).toBe('true')
    five.dispatchEvent(new PointerEvent('pointerenter'))
    expect(spam()).toBe('false')
    panel().querySelector('.stars')!.dispatchEvent(new PointerEvent('pointerleave'))
    expect(spam()).toBe('true')

    five.click()
    await vi.waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'PUBLISH_RATING_STATEMENT', labels: ['from-another-app'] }),
      ),
    )
  })

  it('does not send the saved note as the reason for a retraction', async () => {
    seed(withNote('Old note'))
    const anchor = document.createElement('span')
    document.body.append(anchor)
    openRatingPopover({ target, anchor })
    panel().querySelector<HTMLButtonElement>('.claim-cancel')?.click()
    await vi.waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'CANCEL_RATING_STATEMENT', content: '' }),
      ),
    )
  })
})
