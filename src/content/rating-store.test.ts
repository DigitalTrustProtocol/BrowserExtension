import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_API_VERSION } from '../shared/contracts'
import { RatingStore } from './rating-store'
import type { TrustDescriptor } from './types'

function descriptorFor(value: string): TrustDescriptor {
  return { subject: { type: 'i', value } }
}

function resultFor(value: string) {
  return {
    subject: { type: 'i' as const, value },
    context: '',
    claims: [],
    averageScore: 80,
    claimCount: 1,
    degree: 1,
    sourceEventIds: [],
    computedAt: 0,
    graphVersion: 1,
    paths: [],
    followTrustRed: 25,
    followTrustThreshold: 75,
  }
}

let sendMessage: ReturnType<typeof vi.fn>

beforeEach(() => {
  sendMessage = vi.fn(async (request: { items: { key: string }[] }) => ({
    ok: true,
    version: BACKGROUND_API_VERSION,
    data: {
      graphVersion: 7,
      results: Object.fromEntries(
        request.items.map((item) => [item.key, resultFor(item.key)]),
      ),
    },
  }))
  vi.stubGlobal('chrome', { runtime: { sendMessage } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('RatingStore', () => {
  it('coalesces concurrent requests into one QUERY_RATING_BATCH', async () => {
    const store = new RatingStore()
    store.request('a', descriptorFor('post:id:1'))
    store.request('b', descriptorFor('post:id:2'))
    store.request('a', descriptorFor('post:id:1'))

    await store.flushNow()

    expect(sendMessage).toHaveBeenCalledTimes(1)
    const [request] = sendMessage.mock.calls[0] as [
      { type: string; items: { key: string }[] },
    ]
    expect(request.type).toBe('QUERY_RATING_BATCH')
    expect(request.items.map((item) => item.key)).toEqual(['a', 'b'])
    expect(store.graphVersion).toBe(7)
  })

  it('keeps isLoading true during a mutation even with a cached result', () => {
    const store = new RatingStore()
    store.seed([
      {
        key: 'a',
        descriptor: descriptorFor('post:id:1'),
        result: resultFor('a'),
      },
    ])

    expect(store.isLoading('a')).toBe(false)
    store.beginMutation('a')
    expect(store.isLoading('a')).toBe(true)
    store.endMutation('a')
    expect(store.isLoading('a')).toBe(false)
  })

  it('reports rebuilding until an invalidation re-query returns a normal result', async () => {
    sendMessage.mockImplementationOnce(
      async (request: { items: { key: string }[] }) => ({
        ok: true,
        version: BACKGROUND_API_VERSION,
        data: {
          graphVersion: 7,
          results: Object.fromEntries(
            request.items.map((item) => [
              item.key,
              { ...resultFor(item.key), rebuilding: true },
            ]),
          ),
        },
      }),
    )
    const store = new RatingStore()
    store.subscribe('a', () => undefined)
    store.request('a', descriptorFor('post:id:1'))
    await store.flushNow()
    expect(store.isRebuilding('a')).toBe(true)
    expect(store.isLoading('a')).toBe(false)

    store.invalidateAll()
    await store.flushNow()
    expect(store.isRebuilding('a')).toBe(false)
  })

  it('does not prune a cached result while a mutation is in flight', () => {
    const store = new RatingStore()
    store.seed([
      {
        key: 'a',
        descriptor: descriptorFor('post:id:1'),
        result: resultFor('a'),
      },
    ])
    store.beginMutation('a')
    store.prune()
    expect(store.get('a')).toBeDefined()
    store.endMutation('a')
    store.prune()
    expect(store.get('a')).toBeUndefined()
  })

  it('forgets answers nobody shows when the viewer or the graph changes', async () => {
    const store = new RatingStore()
    const listener = vi.fn()
    store.subscribe('shown', listener)
    store.request('shown', descriptorFor('post:id:1'))
    store.request('scrolled-past', descriptorFor('post:id:2'))
    await store.flushNow()
    listener.mockClear()

    store.refreshSubscribed()
    // Still on screen, so it keeps its answer until the new one is there.
    expect(store.get('shown')).toBeDefined()
    expect(listener).not.toHaveBeenCalled()
    expect(store.get('scrolled-past')).toBeUndefined()

    sendMessage.mockClear()
    store.request('scrolled-past', descriptorFor('post:id:2'))
    await store.flushNow()
    const asked = sendMessage.mock.calls.flatMap(([request]) =>
      (request as { items: { key: string }[] }).items.map((item) => item.key),
    )
    expect(asked).toContain('scrolled-past')
  })

  it('does not keep an answer that was asked for before the change', async () => {
    let answer: (value: unknown) => void = () => {}
    sendMessage.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    )
    const store = new RatingStore()
    store.request('gone', descriptorFor('post:id:1'))
    const flushed = store.flushNow()
    store.refreshSubscribed()
    answer({
      ok: true,
      version: BACKGROUND_API_VERSION,
      data: { graphVersion: 1, results: { gone: resultFor('gone') } },
    })
    await flushed
    expect(store.get('gone')).toBeUndefined()
    expect(store.isLoading('gone')).toBe(false)
  })

  it('keeps only what is watched once it holds more than the limit', async () => {
    const store = new RatingStore()
    store.subscribe('0', () => {})
    store.seed(
      Array.from({ length: 600 }, (_, index) => ({
        key: String(index),
        descriptor: descriptorFor(`post:id:${index}`),
        result: resultFor(String(index)),
      })),
    )
    store.pruneIfLarge(700)
    expect(store.get('599')).toBeDefined()
    store.pruneIfLarge(500)
    expect(store.get('599')).toBeUndefined()
    expect(store.get('0')).toBeDefined()
  })
})
