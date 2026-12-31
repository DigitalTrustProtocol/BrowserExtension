/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_API_VERSION } from '../../shared/contracts'
import type { RatingClaimEvidence, RatingQueryResult, TrustQueryResult } from '../../graph'
import { resetContentI18nForTests } from '../i18n'
import {
  createSaysList,
  pickSays,
  saysOfOthers,
  saysOfRating,
  saysOfTrust,
  type Says,
} from './says-list'

const key = (n: number) => String(n).repeat(64).slice(0, 64)
const subject = { type: 'i', value: 'post:id:1' } as const

function claim(n: number, extra: Partial<RatingClaimEvidence> = {}): RatingClaimEvidence {
  return {
    eventId: `rating-${n}`,
    author: key(n),
    subject,
    context: '',
    score: 20,
    labels: [],
    content: '',
    createdAt: n,
    distance: 1,
    ...extra,
  }
}

const rating = (claims: RatingClaimEvidence[], own?: RatingClaimEvidence) =>
  ({
    claims,
    ...(own ? { own } : {}),
    followTrustRed: 25,
    followTrustThreshold: 75,
  }) as unknown as RatingQueryResult

const says = (n: number, note = ''): Says => ({
  author: key(n),
  own: false,
  answer: '1★',
  tone: 'misleading',
  note,
  createdAt: n,
})

let sendMessage: ReturnType<typeof vi.fn>
let xUsers: Record<string, unknown>
let profiles: Record<string, unknown>

beforeEach(() => {
  resetContentI18nForTests()
  xUsers = {}
  profiles = {}
  sendMessage = vi.fn(async (request: { type: string }) => ({
    ok: true,
    version: BACKGROUND_API_VERSION,
    data: request.type === 'GET_KIND0_PROFILES' ? profiles : xUsers,
  }))
  vi.stubGlobal('chrome', { runtime: { sendMessage } })
})

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('saysOfRating', () => {
  it('has the word, the stars, and the newest answer of each person first', () => {
    const rows = saysOfRating(
      rating([
        claim(1, { labels: ['x-other-app', 'misleading'], content: 'Old photo.' }),
        claim(2, { score: 100 }),
        claim(2, { score: 0, createdAt: 9 }),
      ]),
    )
    expect(rows.map((row) => [row.author, row.answer, row.tone, row.note])).toEqual([
      [key(2), '0★', 'misleading', ''],
      [key(1), 'Misleading 1★', 'misleading', 'Old photo.'],
    ])
  })

  it('does not say that somebody with a very long note wrote none', () => {
    const rows = saysOfRating(rating([claim(1, { content: 'Short.' }), claim(2, { content: 'x'.repeat(200) })]))
    expect(pickSays(rows)).toMatchObject({ shown: [{ note: 'Short.' }], rest: [{ note: '' }], restWithoutNote: false })
  })

  it('marks your own', () => {
    const own = claim(1)
    expect(saysOfRating(rating([own], own))[0]?.own).toBe(true)
  })
})

describe('saysOfTrust', () => {
  const statement = (n: number, value: 1 | 0 | -1, content = '') => ({
    author: key(n),
    value,
    content,
    createdAt: n,
  })
  const trust = (statements: unknown[], direct?: unknown) =>
    ({ statements, ...(direct ? { direct } : {}) }) as unknown as TrustQueryResult

  it('has the answer of each person', () => {
    expect(
      saysOfTrust(trust([statement(1, 1), statement(2, 0), statement(3, -1, 'Sold.')])).map(
        (row) => [row.answer, row.tone, row.note],
      ),
    ).toEqual([
      ['Distrust', 'misleading', 'Sold.'],
      ['Neutral', 'neutral', ''],
      ['Trust', 'trust', ''],
    ])
  })

  it('repeats your own answer only for its note', () => {
    const bare = statement(1, 1)
    expect(saysOfTrust(trust([bare], bare))).toEqual([])
    const noted = statement(1, 1, 'Met them.')
    expect(saysOfTrust(trust([noted], noted))[0]?.note).toBe('Met them.')
  })
})

describe('pickSays', () => {
  it('shows three notes and counts the others', () => {
    const picked = pickSays([says(1), says(2, 'a'), says(3, 'b'), says(4), says(5, 'c')])
    expect(picked.shown.map((row) => row.note)).toEqual(['a', 'b', 'c'])
    expect(picked.rest).toHaveLength(2)
    expect(picked.restWithoutNote).toBe(true)
    expect(pickSays([1, 2, 3, 4].map((n) => says(n, 'x'))).restWithoutNote).toBe(false)
  })

  it('has the nearest notes that were asked for, with your own answer first', () => {
    const own = { ...says(9, 'mine'), own: true }
    const nearest = [says(6, 'x'), says(7, 'y')]
    const picked = pickSays([own, says(1, 'a'), says(2), says(6, 'x')], nearest)
    expect(picked.shown.map((row) => row.note)).toEqual(['mine', 'x', 'y'])
    expect(picked.rest.map((row) => row.author)).toEqual([key(1), key(2)])
    expect(picked.restWithoutNote).toBe(false)
  })

  it('has the notes of others when only your own answer is left', () => {
    const own = { ...says(9), own: true }
    expect(pickSays([own], [says(1, 'a')])).toEqual({
      shown: [own, says(1, 'a')],
      rest: [],
      restWithoutNote: true,
    })
  })

  it('shows the people when nobody wrote a note', () => {
    const picked = pickSays([1, 2, 3, 4].map((n) => says(n)))
    expect(picked.shown).toHaveLength(3)
    expect(picked.restWithoutNote).toBe(false)
  })
})

describe('saysOfOthers', () => {
  const other = { eventId: 'e', author: key(1).toUpperCase(), distance: 2, createdAt: 5, content: ' Old\nphoto. ', labels: ['misleading'] }

  it('has the stars for a post, and the answer for an account', () => {
    const others = (extra: object) => ({ others: [{ ...other, ...extra }], more: false })
    expect(saysOfOthers(others({ score: 20 }), rating([]))).toEqual([
      { author: key(1), own: false, answer: 'Misleading 1★', tone: 'misleading', note: 'Old photo.', createdAt: 5, distance: 2 },
    ])
    const account = { statements: [] } as unknown as TrustQueryResult
    expect(saysOfOthers(others({ value: -1 }), account)[0]).toMatchObject({ answer: 'Distrust' })
    expect(saysOfOthers(undefined, account)).toEqual([])
  })
})

describe('createSaysList', () => {
  const mount = (rows: Says[], onSeeAll = vi.fn(), onHover = true, onError = vi.fn()) => {
    const list = createSaysList({ onSeeAll, onError, onHover })
    document.body.append(list.host)
    list.set(rows)
    return list
  }

  it('shows a note as text, never as markup or a link', () => {
    const { host } = mount([says(1, '<img src=x onerror=alert(1)> https://bad.example')])
    expect(host.querySelector('img, a, .ax-says-note *')).toBeNull()
    expect(host.querySelector('.ax-says-note')?.textContent).toContain('<img')
  })

  it('takes photos from X only, and asks no relay for a name', async () => {
    xUsers = {
      [key(1)]: {
        twitterId: '1',
        displayName: 'Aiko Tan',
        iconPath: 'https://pbs.twimg.com/profile_images/1/abc_normal.jpg',
      },
    }
    profiles = { [key(2)]: { name: 'Nora', picture: 'https://spy.example/me.png' } }
    const { host } = mount([says(1, 'a'), says(2, 'b'), says(3, 'c')])
    await vi.waitFor(() => {
      expect(host.querySelectorAll('.ax-says-name')[2]?.textContent).toMatch(/^npub1/)
    })
    const names = [...host.querySelectorAll('.ax-says-name')].map((el) => el.textContent)
    expect(names.slice(0, 2)).toEqual(['Aiko Tan', 'Nora'])
    expect([...host.querySelectorAll('img')].map((img) => new URL(img.src).host)).toEqual([
      'pbs.twimg.com',
    ])
    expect(host.querySelectorAll('.ax-face.nostr svg')).toHaveLength(2)
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'GET_KIND0_PROFILES',
        pubkeys: [key(2), key(3)],
        storedOnly: true,
      }),
    )
  })

  describe('a person opens in the panel', () => {
    const opened = () =>
      sendMessage.mock.calls
        .map(([request]) => request as { type: string; subject?: unknown })
        .filter((request) => request.type === 'OPEN_SIDE_PANEL')
        .map((request) => request.subject)
    const people = async (onError = vi.fn()) => {
      xUsers = { [key(1)]: { twitterId: '11', displayName: 'Aiko Tan', handle: 'aiko' } }
      profiles = { [key(2)]: { name: 'Nora' } }
      const { host } = mount([says(1, 'a'), says(2, 'b')], vi.fn(), true, onError)
      await vi.waitFor(() => expect(host.textContent).toContain('Nora'))
      return (part: string, n: number) => host.querySelectorAll<HTMLElement>(part)[n]!.click()
    }

    it('from the name and from the photo: the X user, or else the key', async () => {
      const click = await people()
      click('.ax-says-name', 0)
      click('.ax-says-row .ax-face', 0)
      click('.ax-says-name', 1)
      expect(opened()).toEqual([
        { type: 'i', value: 'user:id:11' },
        { type: 'i', value: 'user:id:11' },
        { type: 'p', value: key(2) },
      ])
    })

    it('at once, also before the name is known: Chrome wants it straight from the click', () => {
      const { host } = mount([says(3, 'c')])
      host.querySelector<HTMLElement>('.ax-says-name')!.click()
      expect(opened()).toEqual([{ type: 'p', value: key(3) }])
    })

    it('and says so when that fails', async () => {
      const onError = vi.fn()
      const click = await people(onError)
      sendMessage.mockResolvedValueOnce({ ok: false, error: 'No panel here' })
      click('.ax-says-name', 0)
      await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('No panel here'))
    })
  })

  it('leaves a missing name to the setting of the user after a click', async () => {
    mount([says(1, 'a')], vi.fn(), false)
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2))
    expect(sendMessage.mock.calls[1]?.[0]).not.toHaveProperty('storedOnly')
  })

  it('leads to the panel for the others', () => {
    const onSeeAll = vi.fn()
    const { host } = mount([says(1, 'a'), says(2), says(3)], onSeeAll)
    expect(host.querySelector('.ax-says-count')?.textContent).toBe('+2 without a note')
    host.querySelector<HTMLButtonElement>('.ax-says-all')?.click()
    expect(onSeeAll).toHaveBeenCalledTimes(1)
  })

  it('shows how near a person is, and never for yourself', () => {
    const { host } = mount([{ ...says(9), own: true, distance: 0 }, { ...says(1, 'a'), distance: 1 }, { ...says(2, 'b'), distance: 3 }])
    const degrees = [...host.querySelectorAll<HTMLElement>('.ax-says-degree')]
    expect(degrees.map((el) => [el.textContent, el.title])).toEqual([
      ['1°', 'You trust this person directly'],
      ['3°', '3 steps away from you'],
    ])
  })

  it('leads to the panel when there are more notes and nobody else is counted', () => {
    const list = mount([])
    list.set([], [says(1, 'a')], true)
    expect(list.host.querySelector('.ax-says-count')?.textContent).toBe('')
    expect(list.host.querySelector('.ax-says-all')).not.toBeNull()
    list.set([], [says(1, 'a')], false)
    expect(list.host.querySelector('.ax-says-all')).toBeNull()
  })

  it('is not there when nobody said anything', () => {
    expect(mount([]).host.hidden).toBe(true)
  })

  it('leaves the rows alone when nothing changed', () => {
    const list = mount([says(1, 'a')])
    const row = list.host.querySelector('.ax-says-row')
    list.set([says(1, 'a')])
    expect(list.host.querySelector('.ax-says-row')).toBe(row)
  })
})
