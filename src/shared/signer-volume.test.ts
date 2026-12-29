import { describe, expect, it } from 'vitest'
import {
  asksAboutVolume,
  claimVolume,
  normalizeSignerVolumeChoices,
  type CountedClaim,
} from './signer-volume'

const DAY = 24 * 60 * 60 * 1_000
const now = 20_000 * DAY + 5_000
const claims = (
  count: number,
  day: { dated: number; arrived: number; kind?: number },
): CountedClaim[] =>
  Array.from({ length: count }, () => ({
    kind: day.kind ?? 37914,
    created_at: Math.floor((now + day.dated * DAY) / 1_000),
    firstSeenAt: now + day.arrived * DAY,
  }))

describe('claimVolume', () => {
  it('says nothing about someone who is only active', () => {
    const volume = claimVolume(
      Array.from({ length: 9 }, (_, day) =>
        claims(200, { dated: -day, arrived: 0 }),
      ).flat(),
      now,
    )
    expect(volume).toEqual({ claims: 1_800, inOneDay: 0, basis: 'dated', atLimit: false })
    expect(asksAboutVolume(volume, undefined)).toBe(false)
  })

  it('finds a busy day by the dates, and forgets it after 30 days', () => {
    expect(claimVolume(claims(1_200, { dated: -3, arrived: 0 }), now)).toMatchObject({
      inOneDay: 1_200,
      basis: 'dated',
    })
    expect(claimVolume(claims(1_200, { dated: -31, arrived: 0 }), now).inOneDay).toBe(0)
  })

  it('does not count what came when the person was first read', () => {
    const history = Array.from({ length: 6 }, (_, month) =>
      claims(300, { dated: -40 - month, arrived: -2 }),
    ).flat()
    expect(claimVolume(history, now).inOneDay).toBe(0)
    // Old dates do not hide what comes in later.
    const more = Array.from({ length: 6 }, (_, month) =>
      claims(300, { dated: -40 - month, arrived: -1 }),
    ).flat()
    expect(claimVolume([...history, ...more], now)).toMatchObject({
      inOneDay: 1_800,
      basis: 'arrived',
    })
  })

  it('tells when one kind is at the limit, and not when all kinds together are', () => {
    const spread = (count: number, kind: number) =>
      Array.from({ length: 20 }, (_, day) =>
        claims(count / 20, { dated: -40 - day, arrived: 0, kind }),
      ).flat()
    expect(claimVolume([...spread(1_500, 37914), ...spread(1_500, 37909)], now).atLimit).toBe(false)
    expect(claimVolume(spread(2_000, 37914), now).atLimit).toBe(true)
  })
})

describe('asksAboutVolume', () => {
  const volume = (inOneDay: number) =>
    ({ claims: 9_000, inOneDay, basis: 'dated', atLimit: true }) as const

  it('is quiet after an answer, until it gets much more', () => {
    expect(asksAboutVolume(volume(3_000), undefined)).toBe(true)
    const choice = { keep: 'all', inOneDay: 3_000 } as const
    expect(asksAboutVolume(volume(5_000), choice)).toBe(false)
    expect(asksAboutVolume(volume(6_001), choice)).toBe(true)
  })
})

it('drops choices it cannot read', () => {
  const key = 'a'.repeat(64)
  expect(
    normalizeSignerVolumeChoices({
      [key]: { keep: 'all', inOneDay: 5 },
      ['b'.repeat(64)]: { keep: 'some' },
      short: { keep: 'all' },
    }),
  ).toEqual({ [key]: { keep: 'all', inOneDay: 5 } })
  expect(normalizeSignerVolumeChoices(null)).toEqual({})
})
