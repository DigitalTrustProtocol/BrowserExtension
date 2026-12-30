import { describe, expect, it } from 'vitest'
import { DEFAULT_TRUST_FILTERS } from './x-augmentation'
import {
  anyHideTrustFilterActive,
  collectTimelineTweetSubjects,
  filterTimelineGraphqlPayload,
  isTimelineCursorEntry,
  isFeedPayload,
  mayBeFeed,
  mergeTimelineJsonFilterResolutions,
  postTimelineFilterResolution,
  processTimelineGraphqlPayload,
  readTimelineEntryTweetRef,
  resolutionKey,
  shouldHideTimelineJsonItem,
  type JsonTrustResolution,
} from './timeline-json-filter'

const homePayload = {
  data: {
    home: {
      home_timeline_urt: {
        instructions: [
          {
            type: 'TimelineAddEntries',
            entries: [
              {
                entryId: 'tweet-1',
                content: {
                  itemContent: {
                    tweet_results: {
                      result: {
                        __typename: 'Tweet',
                        rest_id: '111',
                        core: {
                          user_results: {
                            result: { __typename: 'User', rest_id: '1' },
                          },
                        },
                      },
                    },
                  },
                },
              },
              {
                entryId: 'tweet-2',
                content: {
                  itemContent: {
                    tweet_results: {
                      result: {
                        __typename: 'Tweet',
                        rest_id: '222',
                        core: {
                          user_results: {
                            result: { __typename: 'User', rest_id: '2' },
                          },
                        },
                      },
                    },
                  },
                },
              },
              {
                entryId: 'promoted-3',
                content: {
                  itemContent: {
                    promotedMetadata: { impression_id: 'x' },
                    tweet_results: {
                      result: {
                        __typename: 'Tweet',
                        rest_id: '333',
                        core: {
                          user_results: {
                            result: { __typename: 'User', rest_id: '3' },
                          },
                        },
                      },
                    },
                  },
                },
              },
              {
                entryId: 'cursor-bottom-0',
                content: { __typename: 'TimelineTimelineCursor' },
              },
            ],
          },
        ],
      },
    },
  },
}

describe('timeline-json-filter', () => {
  it('knows a list of posts by what it holds, whatever it is called', () => {
    expect(mayBeFeed(JSON.stringify(homePayload))).toBe(true)
    expect(isFeedPayload(homePayload)).toBe(true)
    const { instructions } = homePayload.data.home.home_timeline_urt
    expect(isFeedPayload({ data: { anything: { new: { instructions } } } })).toBe(true)
    expect(isFeedPayload({ data: { user: { name: 'nasa' } } })).toBe(false)
    expect(isFeedPayload({ data: { x: { instructions: [{ entries: [] }] } } })).toBe(false)
  })

  it('does not take a post with its answers for a list', () => {
    const { instructions } = homePayload.data.home.home_timeline_urt
    expect(
      isFeedPayload({ data: { threaded_conversation_with_injections_v2: { instructions } } }),
    ).toBe(false)
    const thread = structuredClone(instructions) as Array<{ entries: Array<{ entryId: string }> }>
    thread[0]!.entries[0]!.entryId = 'conversationthread-1'
    expect(isFeedPayload({ data: { renamed: { instructions: thread } } })).toBe(false)
  })

  it('treats hide toggles as active for JSON hide', () => {
    expect(
      anyHideTrustFilterActive({
        ...DEFAULT_TRUST_FILTERS,
        distrusted: false,
      }),
    ).toBe(false)
    expect(
      anyHideTrustFilterActive({
        ...DEFAULT_TRUST_FILTERS,
        distrusted: true,
      }),
    ).toBe(true)
  })

  it('hides when author or post resolution is on and never hides ads', () => {
    expect(
      shouldHideTimelineJsonItem({
        filters: { ...DEFAULT_TRUST_FILTERS, trusted: false },
        authorResolution: 'trusted',
        promoted: false,
      }),
    ).toBe(false)
    expect(
      shouldHideTimelineJsonItem({
        filters: { ...DEFAULT_TRUST_FILTERS, trusted: true },
        authorResolution: 'trusted',
        promoted: false,
      }),
    ).toBe(true)
    expect(
      shouldHideTimelineJsonItem({
        filters: { ...DEFAULT_TRUST_FILTERS, trusted: true },
        authorResolution: 'trusted',
        promoted: true,
      }),
    ).toBe(false)
    expect(
      shouldHideTimelineJsonItem({
        filters: { ...DEFAULT_TRUST_FILTERS, distrusted: true },
        authorResolution: 'trusted',
        postResolution: 'distrusted',
        promoted: false,
      }),
    ).toBe(true)
  })

  it('reads tweet refs and cursors from entries', () => {
    const entries =
      homePayload.data.home.home_timeline_urt.instructions[0]!.entries
    expect(readTimelineEntryTweetRef(entries[0])).toEqual({
      postId: '111',
      userId: '1',
      promoted: false,
    })
    expect(readTimelineEntryTweetRef(entries[2])?.promoted).toBe(true)
    expect(isTimelineCursorEntry(entries[3])).toBe(true)
  })

  it('filters home timeline entries by resolution map', () => {
    const { payload, removed } = filterTimelineGraphqlPayload(homePayload, {
      filters: { ...DEFAULT_TRUST_FILTERS, trusted: true },
      resolutions: {
        [resolutionKey('user', '1')]: 'trusted',
        [resolutionKey('post', '111')]: 'none',
        [resolutionKey('user', '2')]: 'none',
        [resolutionKey('post', '222')]: 'none',
        [resolutionKey('user', '3')]: 'trusted',
        [resolutionKey('post', '333')]: 'none',
      },
    })
    expect(removed).toBe(1)
    const entries = (
      payload as typeof homePayload
    ).data.home.home_timeline_urt.instructions[0]!.entries
    expect(entries.map((e) => e.entryId)).toEqual([
      'tweet-2',
      'promoted-3',
      'cursor-bottom-0',
    ])
  })

  it('keeps posts by authors that were not looked up yet', () => {
    const { removed } = filterTimelineGraphqlPayload(homePayload, {
      filters: { ...DEFAULT_TRUST_FILTERS, none: true },
      resolutions: { [resolutionKey('post', '111')]: 'none' },
    })
    expect(removed).toBe(0)
  })

  it.each([
    ['none', 'trusted', 'none', false],
    ['none', 'mixed', 'none', false],
    ['none', 'distrusted', 'none', false],
    ['none', 'none', 'trusted', false],
    ['none', 'none', 'mixed', false],
    ['none', 'none', 'distrusted', false],
    ['none', 'none', 'none', true],
    ['none', 'none', undefined, true],
    ['none', undefined, 'none', false],
    ['none', undefined, undefined, false],
    ['distrusted', 'trusted', 'distrusted', true],
    ['distrusted', 'distrusted', 'none', true],
    ['distrusted', 'none', 'none', false],
  ] as const)(
    'with "%s" hidden, author %s and post %s: hide = %s',
    (toggle, authorResolution, postResolution, hidden) => {
      const item = {
        filters: { ...DEFAULT_TRUST_FILTERS, [toggle]: true },
        authorResolution,
        postResolution,
      }
      expect(shouldHideTimelineJsonItem({ ...item, promoted: false })).toBe(
        hidden,
      )
      expect(shouldHideTimelineJsonItem({ ...item, promoted: true })).toBe(false)
    },
  )

  it('strips all organics when every hide toggle is on', () => {
    const { removed, payload } = filterTimelineGraphqlPayload(homePayload, {
      filters: {
        trusted: true,
        mixed: true,
        distrusted: true,
        none: true,
      },
      resolutions: {},
    })
    expect(removed).toBe(2)
    const entries = (
      payload as typeof homePayload
    ).data.home.home_timeline_urt.instructions[0]!.entries
    expect(entries.map((e) => e.entryId)).toEqual([
      'promoted-3',
      'cursor-bottom-0',
    ])
    // Paid ads are X's business: with nothing else left they stay as X sent them.
    expect(entries[0]).toEqual(
      homePayload.data.home.home_timeline_urt.instructions[0]!.entries[2],
    )
  })

  it('changes nothing when every hide toggle is off', () => {
    const { payload, removed } = processTimelineGraphqlPayload(
      homePayload,
      {
        filters: { ...DEFAULT_TRUST_FILTERS },
        resolutions: {},
      },
    )
    expect(removed).toBe(0)
    expect(
      (payload as typeof homePayload).data.home.home_timeline_urt.instructions[0]!
        .entries,
    ).toHaveLength(4)
  })

  it('collects subjects for trust resolve', () => {
    const subjects = collectTimelineTweetSubjects(homePayload)
    expect(subjects).toEqual(
      expect.arrayContaining([
        { kind: 'user', id: '1' },
        { kind: 'post', id: '111' },
        { kind: 'user', id: '2' },
        { kind: 'post', id: '222' },
      ]),
    )
    // Promoted entries are not collected — hide always skips ads.
    expect(subjects.some((s) => s.id === '3' || s.id === '333')).toBe(false)
  })
})

describe('postTimelineFilterResolution', () => {
  it('classifies a post rating with the custom red / green cuts', () => {
    expect(
      postTimelineFilterResolution({
        ratingScore: 71,
        ratingBand: { red: 25, green: 60 },
      }),
    ).toBe('trusted')
    expect(
      postTimelineFilterResolution({
        ratingScore: 71,
        ratingBand: { red: 25, green: 75 },
      }),
    ).toBe('mixed')
    expect(
      postTimelineFilterResolution({
        ratingScore: 20,
        ratingBand: { red: 40, green: 75 },
      }),
    ).toBe('distrusted')
  })

  it('falls back to post trust when there is no rating score', () => {
    expect(
      postTimelineFilterResolution({ trustResolution: 'trusted' }),
    ).toBe('trusted')
    expect(postTimelineFilterResolution({})).toBe('none')
  })
})

describe('mergeTimelineJsonFilterResolutions', () => {
  it('uses author trust and post rating against the same band', () => {
    expect(
      mergeTimelineJsonFilterResolutions({
        subjects: [
          { kind: 'user', id: '1' },
          { kind: 'post', id: '111' },
        ],
        trustByKey: {
          [resolutionKey('user', '1')]: { resolution: 'mixed' },
          [resolutionKey('post', '111')]: { resolution: 'trusted' },
        },
        ratingByKey: {
          [resolutionKey('post', '111')]: {
            averageScore: 30,
            followTrustRed: 40,
            followTrustThreshold: 70,
          },
        },
      }),
    ).toEqual({
      [resolutionKey('user', '1')]: 'mixed',
      [resolutionKey('post', '111')]: 'distrusted',
    })
  })

  describe('own posts and reposts', () => {
    const tweet = (postId: string, userId: string, legacy: object = {}) => ({
      tweet_results: {
        result: { __typename: 'Tweet', rest_id: postId, core: { user_results: { result: { rest_id: userId } } }, legacy },
      },
    })
    const entry = (postId: string, userId: string, legacy?: object, ad?: object) => ({
      entryId: `tweet-${postId}`,
      content: { itemContent: { ...tweet(postId, userId, legacy), ...ad } },
    })
    const repost = (original: [string, string], ad?: object) =>
      entry('1', '10', { retweeted_status_result: tweet(...original).tweet_results }, ad)
    const removed = (
      item: object,
      filters: object,
      resolutions: Record<string, JsonTrustResolution>,
      viewerId?: string,
    ) =>
      processTimelineGraphqlPayload(
        { instructions: [{ entries: [item] }] },
        { filters: { ...DEFAULT_TRUST_FILTERS, ...filters }, resolutions, viewerId },
      ).removed

    it('never hides the posts of the signed-in user', () => {
      const own = entry('7', '42')
      const all = { trusted: true, mixed: true, distrusted: true, none: true }
      const known = { 'user:42': 'none', 'post:7': 'distrusted' } as const
      expect(removed(own, { none: true, distrusted: true }, known)).toBe(1)
      expect(removed(own, { none: true, distrusted: true }, known, '42')).toBe(0)
      expect(removed(own, all, {}, '42')).toBe(0)
      expect(removed(own, all, {}, '43')).toBe(1)
    })

    it('hides a repost for its original author or post as well as for who reposts', () => {
      const on = { distrusted: true, none: true }
      const item = repost(['2', '66'])
      expect(removed(item, on, { 'user:10': 'trusted', 'user:66': 'distrusted' })).toBe(1)
      expect(removed(item, on, { 'user:10': 'trusted', 'post:2': 'distrusted' })).toBe(1)
      expect(removed(item, on, { 'user:10': 'distrusted', 'user:66': 'trusted' })).toBe(1)
      // "No evidence" is about who reposts only.
      expect(removed(item, on, { 'user:10': 'trusted', 'user:66': 'none', 'post:2': 'none' })).toBe(0)
      expect(removed(item, on, { 'user:10': 'none', 'user:66': 'trusted' })).toBe(1)
      // An ad, and the own post in somebody's repost.
      const ad = repost(['2', '66'], { promotedMetadata: {} })
      expect(removed(ad, on, { 'user:66': 'distrusted' })).toBe(0)
      expect(removed(repost(['2', '42']), on, { 'post:2': 'distrusted' }, '42')).toBe(0)
    })

    it('asks about the originals too, after everybody else', () => {
      expect(
        collectTimelineTweetSubjects({
          instructions: [{ entries: [repost(['2', '66']), entry('3', '11')] }],
        }).map(({ kind, id }) => `${kind}:${id}`),
      ).toEqual(['user:10', 'post:1', 'user:11', 'post:3', 'user:66', 'post:2'])
    })
  })
})
