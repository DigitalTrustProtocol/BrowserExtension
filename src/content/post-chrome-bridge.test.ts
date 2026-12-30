/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./ui/card-title', () => ({
  readPostHeadline: vi.fn(() => 'cached headline'),
  readPostDetails: vi.fn(() => ({ text: 'The whole text' })),
}))

import {
  noteDomPostChrome,
  onPostTrustResolved,
  startPostChromeBridge,
} from './post-chrome-bridge'
import { ratingStore } from './rating-store'
import { seenPostChrome } from './seen-posts'
import { trustDescriptor } from './trust-helpers'
import { descriptorKey } from './trust-store'
import { readPostHeadline } from './ui/card-title'

const readPostHeadlineMock = vi.mocked(readPostHeadline)

describe('noteDomPostChrome', () => {
  let bridge: { stop(): void }

  beforeEach(() => {
    readPostHeadlineMock.mockClear()
    bridge = startPostChromeBridge({ subscribeInbound: () => () => {} })
  })

  afterEach(() => {
    bridge.stop()
  })

  it('reads the headline once per post and reuses it on repeat scans', () => {
    const article = document.createElement('article')

    noteDomPostChrome('123', article)
    noteDomPostChrome('123', article)
    noteDomPostChrome('123', article)
    expect(readPostHeadlineMock).toHaveBeenCalledTimes(1)

    noteDomPostChrome('456', article)
    expect(readPostHeadlineMock).toHaveBeenCalledTimes(2)
  })

  describe('sending to the worker', () => {
    const sendMessage = vi.fn(async () => ({
      ok: true,
      version: 1,
      data: { upserted: 1 },
    }))

    beforeEach(() => {
      vi.useFakeTimers()
      sendMessage.mockClear()
      vi.stubGlobal('chrome', { runtime: { sendMessage } })
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })

    function sentPosts(): Array<{ postId: string; headline?: string }> {
      return sendMessage.mock.calls.flatMap(
        (call) =>
          (call as unknown as [{ posts: Array<{ postId: string }> }])[0].posts,
      )
    }

    function rate(postId: string): void {
      const descriptor = trustDescriptor({ type: 'post', id: postId, url: '' })!
      ratingStore.seed([
        {
          key: descriptorKey(descriptor),
          descriptor,
          result: { claimCount: 1 } as never,
        },
      ])
    }

    it('sends text and picture only of what the user rated', async () => {
      const article = document.createElement('article')
      rate('910')
      noteDomPostChrome('910', article, { handle: 'nasa' })
      await vi.advanceTimersByTimeAsync(200)
      expect(sentPosts()).toEqual([expect.not.objectContaining({ details: expect.anything() })])
      expect(seenPostChrome('910')?.details).toEqual({ text: 'The whole text' })

      const descriptor = trustDescriptor({ type: 'post', id: '910', url: '' })!
      ratingStore.seed([
        { key: descriptorKey(descriptor), descriptor, result: { claimCount: 1, own: { score: 80 } } as never },
      ])
      for (let pass = 0; pass < 3; pass += 1) {
        onPostTrustResolved('910')
        await vi.advanceTimersByTimeAsync(200)
      }
      expect(sentPosts()).toHaveLength(2)
      expect(sentPosts()[1]).toMatchObject({ postId: '910', details: { text: 'The whole text' } })
    })

    it('keeps no words of a protected account', () => {
      const article = document.createElement('article')
      article.innerHTML = '<svg data-testid="icon-lock"></svg>'
      noteDomPostChrome('920', article, { handle: 'nasa' })
      expect(seenPostChrome('920')).toMatchObject({ postId: '920', authorHandle: 'nasa' })
      expect(seenPostChrome('920')).not.toHaveProperty('headline')
      expect(seenPostChrome('920')).not.toHaveProperty('details')
    })

    it('sends a rated post once, and again only when something new is known', async () => {
      const article = document.createElement('article')
      rate('900')
      for (let pass = 0; pass < 5; pass += 1) {
        noteDomPostChrome('900', article, { handle: 'nasa' })
        await vi.advanceTimersByTimeAsync(200)
      }
      expect(sentPosts()).toHaveLength(1)

      noteDomPostChrome('900', article, { handle: 'nasa', twitterId: '11348282' })
      await vi.advanceTimersByTimeAsync(200)
      expect(sentPosts()).toHaveLength(2)
      expect(sentPosts()[1]).toMatchObject({
        headline: 'cached headline',
        authorTwitterId: '11348282',
      })
    })

    it('still knows the headline of a post after hundreds of others', async () => {
      const article = document.createElement('article')
      for (let index = 1; index <= 450; index += 1) {
        noteDomPostChrome(String(index), article)
      }
      rate('450')
      onPostTrustResolved('450')
      await vi.advanceTimersByTimeAsync(200)
      expect(sentPosts()).toMatchObject([
        { postId: '450', headline: 'cached headline' },
      ])
    })
  })
})
