import { describe, expect, it } from 'vitest'
import { generateSecretKey, getPublicKey } from 'nostr-tools'
import {
  buildAvatarFromObservation,
  isNostrConfirmed,
  mergeXIdentityProfileFromObservation,
  nextIdentityLink,
  preserveAvatarFields,
} from './x-identity-row'
import type { AvatarRecord } from '../storage/types'

function hexKey(): string {
  return getPublicKey(generateSecretKey()).toLowerCase()
}

describe('nextIdentityLink', () => {
  it('stores the first pubkey when the row has no link', () => {
    const first = hexKey()
    const second = hexKey()
    expect(
      nextIdentityLink(undefined, {
        pubkeys: [first, second],
        observedAt: 10,
      }),
    ).toEqual({ identityLink: first, identityLinkAt: 10 })
  })

  it('keeps the stored pubkey when a newer bio still names it', () => {
    const kept = hexKey()
    const other = hexKey()
    expect(
      nextIdentityLink(
        { identityLink: kept, identityLinkAt: 10 },
        { pubkeys: [other, kept], asOf: 20, observedAt: 20 },
      ),
    ).toEqual({ identityLink: kept, identityLinkAt: 20 })
  })

  it('replaces with the first pubkey when the stored one is gone', () => {
    const stored = hexKey()
    const first = hexKey()
    expect(
      nextIdentityLink(
        { identityLink: stored, identityLinkAt: 10 },
        { pubkeys: [first, hexKey()], asOf: 20, observedAt: 20 },
      ),
    ).toEqual({ identityLink: first, identityLinkAt: 20 })
  })

  it('clears both fields when a newer bio names no pubkey', () => {
    expect(
      nextIdentityLink(
        { identityLink: hexKey(), identityLinkAt: 10 },
        { pubkeys: [], asOf: 20, observedAt: 20 },
      ),
    ).toEqual({ identityLink: '' })
  })

  it('ignores an older bio and a carrier with no date', () => {
    const stored = { identityLink: hexKey(), identityLinkAt: 20 }
    expect(
      nextIdentityLink(stored, { pubkeys: [hexKey()], asOf: 10, observedAt: 10 }),
    ).toBeUndefined()
    expect(
      nextIdentityLink(stored, { pubkeys: [], observedAt: 30 }),
    ).toBeUndefined()
  })

  it('confirms only when identityLink matches the self-bind pubkey', () => {
    const hex = hexKey()
    const other = hexKey()
    expect(isNostrConfirmed({ identityLink: hex }, hex)).toBe(true)
    expect(isNostrConfirmed({ identityLink: hex }, other)).toBe(false)
    expect(isNostrConfirmed({ identityLink: hex })).toBe(false)
  })
})

describe('buildAvatarFromObservation', () => {
  it('keeps the stored identity link while updating chrome', () => {
    const link = hexKey()
    const existing: AvatarRecord = {
      twitterId: '11348282',
      handle: 'nasa',
      identityLink: link,
      identityLinkAt: 50,
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    }
    const { record, dataChanged } = buildAvatarFromObservation(existing, {
      twitterId: '11348282',
      handle: 'nasa',
      displayName: 'NASA',
      iconPath: 'profile_images/1/nasa',
      observedAt: 99,
      sourceOperation: 'UserByScreenName',
    })
    expect(dataChanged).toBe(true)
    expect(record.identityLink).toBe(link)
    expect(record.identityLinkAt).toBe(50)
    expect(record.displayName).toBe('NASA')
    expect(record.lastSeen).toBe(99)
  })

  it('counts seen days and keeps them on a chrome rewrite', () => {
    const day = 24 * 60 * 60 * 1000
    const observe = (existing: AvatarRecord | undefined, observedAt: number) =>
      buildAvatarFromObservation(existing, {
        twitterId: '11348282',
        handle: 'nasa',
        observedAt,
        sourceOperation: 'UserByScreenName',
      }).record
    const first = observe(undefined, day)
    expect(first.seenDays).toBe(1)
    expect(first.identityLink).toBe('')
    const sameDay = observe(first, day + 1_000)
    expect(sameDay.seenDays).toBe(1)
    const nextDay = observe(sameDay, 2 * day)
    expect(nextDay.seenDays).toBe(2)
    expect(preserveAvatarFields(nextDay).seenDays).toBe(2)
  })
})

describe('mergeXIdentityProfileFromObservation', () => {
  it('detects profile changes', () => {
    expect(
      mergeXIdentityProfileFromObservation(
        {
          twitterId: '1',
          handle: 'a',
          displayName: 'Old',
          identityLink: '',
          createdAt: 1,
          updatedAt: 1,
          lastSeen: 1,
        },
        { displayName: 'New', observedAt: 2 },
      ).profileChanged,
    ).toBe(true)
  })

  it('keeps a stored banner when a later observation only has avatar chrome', () => {
    const merged = mergeXIdentityProfileFromObservation(
      {
        twitterId: '44196397',
        handle: 'elonmusk',
        iconPath: 'profile_images/44196397/avatar',
        bannerPath: 'profile_banners/44196397/1774145451',
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      },
      {
        iconPath: 'profile_images/44196397/avatar',
        observedAt: 2,
      },
    )
    expect(merged.bannerPath).toBe('profile_banners/44196397/1774145451')
    expect(merged.profileChanged).toBe(false)
  })

  it('records a new bannerPath as a profile change', () => {
    const merged = mergeXIdentityProfileFromObservation(
      {
        twitterId: '44196397',
        handle: 'elonmusk',
        iconPath: 'profile_images/44196397/avatar',
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      },
      {
        bannerPath: 'profile_banners/44196397/1774145451',
        observedAt: 2,
      },
    )
    expect(merged.bannerPath).toBe('profile_banners/44196397/1774145451')
    expect(merged.profileChanged).toBe(true)
  })

  it('upgrades a legacy icon stem to a stored HTTPS avatar URL', () => {
    const merged = mergeXIdentityProfileFromObservation(
      {
        twitterId: '13298072',
        handle: 'tesla',
        iconPath: 'profile_images/1337607516008501250/6Ggc4S5n',
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      },
      {
        iconPath:
          'https://pbs.twimg.com/profile_images/1337607516008501250/6Ggc4S5n_normal.png',
        observedAt: 2,
      },
    )
    expect(merged.iconPath).toBe(
      'https://pbs.twimg.com/profile_images/1337607516008501250/6Ggc4S5n_normal.png',
    )
    expect(merged.profileChanged).toBe(true)
  })

  it('keeps a stored HTTPS avatar URL when a later observation only has a stem', () => {
    const merged = mergeXIdentityProfileFromObservation(
      {
        twitterId: '13298072',
        handle: 'tesla',
        iconPath:
          'https://pbs.twimg.com/profile_images/1337607516008501250/6Ggc4S5n_normal.png',
        identityLink: '',
        createdAt: 1,
        updatedAt: 1,
        lastSeen: 1,
      },
      {
        iconPath: 'profile_images/1337607516008501250/6Ggc4S5n',
        observedAt: 2,
      },
    )
    expect(merged.iconPath).toBe(
      'https://pbs.twimg.com/profile_images/1337607516008501250/6Ggc4S5n_normal.png',
    )
    expect(merged.profileChanged).toBe(false)
  })

  it('records verifiedType and clears it on a none observation', () => {
    const existing: AvatarRecord = {
      twitterId: '44196397',
      handle: 'elonmusk',
      verifiedType: 'blue',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    }
    const set = mergeXIdentityProfileFromObservation(existing, {
      verifiedType: 'business',
      observedAt: 2,
    })
    expect(set.verifiedType).toBe('business')
    expect(set.profileChanged).toBe(true)
    const cleared = mergeXIdentityProfileFromObservation(existing, {
      verifiedType: 'none',
      observedAt: 3,
    })
    expect(cleared.verifiedType).toBeUndefined()
    expect(cleared.profileChanged).toBe(true)
    const preserved = mergeXIdentityProfileFromObservation(existing, {
      displayName: 'Elon Musk',
      observedAt: 4,
    })
    expect(preserved.verifiedType).toBe('blue')
  })

  it('clears affiliation when affiliationObserved with no badge', () => {
    const existing: AvatarRecord = {
      twitterId: '44196397',
      handle: 'elonmusk',
      affiliationBadgePath:
        'https://pbs.twimg.com/profile_images/1337607516008501250/6Ggc4S5n_normal.png',
      affiliationLabel: 'Tesla',
      identityLink: '',
      createdAt: 1,
      updatedAt: 1,
      lastSeen: 1,
    }
    const cleared = mergeXIdentityProfileFromObservation(existing, {
      affiliationObserved: true,
      observedAt: 2,
    })
    expect(cleared.affiliationBadgePath).toBeUndefined()
    expect(cleared.affiliationLabel).toBeUndefined()
    expect(cleared.profileChanged).toBe(true)
  })
})
