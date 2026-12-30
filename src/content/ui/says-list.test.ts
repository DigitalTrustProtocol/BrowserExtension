/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_API_VERSION } from '../../shared/contracts'
import type { RatingClaimEvidence, RatingQueryResult, TrustQueryResult } from '../../graph'
import { resetContentI18nForTests } from '../i18n'
import {
  createSaysList,
  noteLine,
  pickSays,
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

describe('noteLine', () => {
  it('keeps a note of another app from filling the screen', () => {
    expect(noteLine('one\n\n\n\n\ntwo')).toBe('one two')
    expect([...noteLine('ab'.repeat(500))]).toHaveLength(145)
    expect(noteLine(undefined)).toBe('')
  })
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

  it('shows the people when nobody wrote a note', () => {
    const picked = pickSays([1, 2, 3, 4].map((n) => says(n)))
    expect(picked.shown).toHaveLength(3)
    expect(picked.restWithoutNote).toBe(false)
  })
})

describe('createSaysList', () => {
  const mount = (rows: Says[], onSeeAll = vi.fn(), onHover = true) => {
    const list = createSaysList({ onSeeAll, onHover })
    document.body.append(list.host)
    list.set(rows)
    return list
  }

  it('shows a note as text, never as markup or a link', () => {
    const { host } = mount([says(1, '<img src=x onerror=alert(1)> https://bad.example')])
    expect(host.querySelector('img, a')).toBeNull()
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
