/** @vitest-environment happy-dom */
import { describe, expect, it } from 'vitest'
import {
  JSON_TRUST_FILTER_SOURCE,
  JSON_TRUST_FILTER_VERSION,
  writeViewerDataset,
} from '../shared/json-trust-filter-messages'
import { resolutionKey } from '../shared/timeline-json-filter'
import { writeTrustFiltersDataset } from '../shared/trust-filters-dataset'
import { DEFAULT_TRUST_FILTERS } from '../shared/x-augmentation'
import { createJsonTrustFilterController } from './json-trust-filter'

describe('createJsonTrustFilterController', () => {
  it('clears cached resolutions on reset and ignores stale epoch results', () => {
    const handlers: Array<(data: unknown) => void> = []
    const controller = createJsonTrustFilterController(window, {
      post() {},
      subscribe(handler) {
        handlers.push(handler)
        return () => undefined
      },
    })

    controller.applyConfig({
      enabled: true,
      filters: { ...DEFAULT_TRUST_FILTERS, distrusted: true },
      resolutions: { [resolutionKey('user', '1')]: 'distrusted' },
    })
    expect(controller.resolutions[resolutionKey('user', '1')]).toBe(
      'distrusted',
    )

    controller.applyConfig({
      enabled: true,
      filters: { ...DEFAULT_TRUST_FILTERS, distrusted: true },
      resetResolutions: true,
    })
    expect(controller.resolutions[resolutionKey('user', '1')]).toBeUndefined()

    for (const handler of handlers) {
      handler({
        source: JSON_TRUST_FILTER_SOURCE,
        version: JSON_TRUST_FILTER_VERSION,
        type: 'resolve-result',
        requestId: 'jtf-0-stale',
        resolutions: { [resolutionKey('user', '1')]: 'trusted' },
      })
    }
    expect(controller.resolutions[resolutionKey('user', '1')]).toBeUndefined()

    for (const handler of handlers) {
      handler({
        source: JSON_TRUST_FILTER_SOURCE,
        version: JSON_TRUST_FILTER_VERSION,
        type: 'resolve-result',
        requestId: 'jtf-1-fresh',
        resolutions: { [resolutionKey('user', '1')]: 'mixed' },
      })
    }
    expect(controller.resolutions[resolutionKey('user', '1')]).toBe('mixed')

    controller.uninstall()
  })

  it('keeps an unknown author on the first page, looks it up, then decides', () => {
    const sent: Array<{ subjects?: Array<{ kind: string; id: string }> }> = []
    const controller = createJsonTrustFilterController(window, {
      post: (data) => void sent.push(data as (typeof sent)[number]),
      subscribe: () => () => undefined,
    })
    controller.applyConfig({
      enabled: true,
      filters: { ...DEFAULT_TRUST_FILTERS, none: true, distrusted: true },
      resolutions: { [resolutionKey('user', '3')]: 'distrusted' },
    })
    const tweet = (postId: string, userId: string) => ({
      entry_id: `tweet-${postId}`,
      content: {
        itemContent: {
          tweet_results: {
            result: {
              __typename: 'Tweet',
              rest_id: postId,
              core: { user_results: { result: { rest_id: userId } } },
            },
          },
        },
      },
    })
    const page = (from: number) => ({
      instructions: [
        {
          type: 'TimelineAddEntries',
          entries: ['1', '2', '3'].map((user, i) => tweet(`${from + i}`, user)),
        },
      ],
    })

    // Only the author already known as distrusted goes.
    expect(controller.filterPayloadSync(page(10))?.removed).toBe(1)
    // The hidden post is asked about as well.
    expect(sent[0]?.subjects?.map(({ kind, id }) => `${kind}:${id}`)).toEqual(
      expect.arrayContaining(['user:1', 'user:2', 'post:12']),
    )

    controller.mergeResolutions({
      [resolutionKey('user', '1')]: 'none',
      [resolutionKey('user', '2')]: 'trusted',
    })
    const next = controller.filterPayloadSync(page(20))?.payload as ReturnType<
      typeof page
    >
    expect(next.instructions[0]!.entries.map((entry) => entry.entry_id)).toEqual(
      ['tweet-21'],
    )
    controller.uninstall()
  })

  it('drops the oldest verdicts on a long scroll', () => {
    const controller = createJsonTrustFilterController(window, {
      post() {},
      subscribe: () => () => undefined,
    })
    for (let page = 0; page < 5; page += 1) {
      controller.mergeResolutions(
        Object.fromEntries(
          Array.from({ length: 1_000 }, (_, i) => [
            resolutionKey('post', `${page * 1_000 + i + 1}`),
            'none' as const,
          ]),
        ),
      )
    }
    expect(Object.keys(controller.resolutions)).toHaveLength(4_000)
    expect(controller.resolutions['post:5000']).toBe('none')
    controller.uninstall()
  })

  it('keeps the own posts, also when a page comes before the first message', () => {
    const controller = createJsonTrustFilterController(window, {
      post() {},
      subscribe: () => () => undefined,
    })
    const all = { trusted: true, mixed: true, distrusted: true, none: true }
    writeTrustFiltersDataset(document, all)
    writeViewerDataset(document, '42')
    const entries = ['42', '43'].map((user) => ({
      entryId: `tweet-${user}`,
      content: {
        itemContent: {
          tweet_results: { result: { rest_id: `1${user}`, core: { user_results: { result: { rest_id: user } } } } },
        },
      },
    }))
    const left = controller.filterPayloadSync({ instructions: [{ entries }] })?.payload
    expect(JSON.stringify(left)).toContain('tweet-42')
    expect(JSON.stringify(left)).not.toContain('tweet-43')
    writeViewerDataset(document, undefined)
    writeTrustFiltersDataset(document, DEFAULT_TRUST_FILTERS)
    controller.uninstall()
  })
})
