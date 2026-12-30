/** @vitest-environment happy-dom */
import { describe, expect, it, vi } from 'vitest'
import { clearConsentDataset, writeConsentDataset } from '../shared/data-consent'
import { writeTrustFiltersDataset } from '../shared/trust-filters-dataset'
import { tweetDetailFixture } from './__fixtures__/tweet-detail'
import {
  extractObservedXIdentities,
  installXIdentityObserver,
  readServerAnswers,
  watchServerAnswers,
} from './identity-observer'

describe('identity observer on the page', () => {
  describe('first page drawn by the server', () => {
    const REQUEST =
      '$R[9]=[$R[10]={kind:0,requestId:0,key:"v",a:$R[11]={name:"viewerQuery"}},' +
      '{kind:0,requestId:4,key:"[\\"a\\"]",a:{name:"TweetDetail"}}]'
    /** As X writes it: JSON in a JS string, with `<` as \x3C. */
    const answer = (requestId: number, payload: unknown) =>
      `$R[7]($R[1],$R[45]={kind:1,requestId:${requestId},key:"k",result:$R[46]={kind:0,value:${JSON.stringify(
        JSON.stringify(payload),
      ).replaceAll('<', '\\x3C')}}});document.currentScript.remove()`

    it('reads allowlisted answers only, and keeps the names between scripts', () => {
      const names = new Map<string, string>()
      expect(readServerAnswers(REQUEST, names)).toEqual([])
      const payload = { data: { text: 'a "quoted" <b> \\ back\\x3C\nslash\\' } }
      expect(
        readServerAnswers(answer(0, { private: 1 }) + answer(4, payload), names),
      ).toEqual([{ operation: 'TweetDetail', payload }])
    })

    it('ignores an answer it cannot read', () => {
      const names = new Map([['4', 'TweetDetail']])
      expect(
        readServerAnswers(
          '{kind:1,requestId:4,key:"k",result:$R[1]={kind:0,value:"{\\"broken"}}',
          names,
        ),
      ).toEqual([])
      expect(
        readServerAnswers(
          '{kind:1,requestId:4,key:"k",result:$R[1]={kind:0,value:"no end',
          names,
        ),
      ).toEqual([])
    })

    it('reads each script once and stops when the page has loaded', async () => {
      // happy-dom holds observer callbacks weakly only. Keep ours alive.
      vi.stubGlobal(
        'WeakRef',
        class {
          readonly value: unknown
          constructor(value: unknown) {
            this.value = value
          }
          deref(): unknown {
            return this.value
          }
        },
      )
      const readyState = vi
        .spyOn(document, 'readyState', 'get')
        .mockReturnValue('loading')
      const accepted: string[] = []
      watchServerAnswers(document, (payload, operation) => {
        accepted.push(
          ...extractObservedXIdentities(payload, operation).map((i) => i.handle),
        )
      })
      const add = async (text: string) => {
        const script = document.createElement('script')
        script.type = 'text/plain'
        script.textContent = text
        document.body.append(script)
        script.remove()
        await new Promise((resolve) => setTimeout(resolve, 30))
      }
      await add(REQUEST)
      await add(answer(4, tweetDetailFixture))
      expect(accepted).toHaveLength(1)

      document.dispatchEvent(new Event('DOMContentLoaded'))
      await add(answer(4, tweetDetailFixture))
      expect(accepted).toHaveLength(1)

      // Before the user's yes is known the scripts wait, and none is lost.
      let agreed = false
      const later: string[] = []
      watchServerAnswers(
        document,
        (_payload, operation) => void later.push(operation),
        () => agreed,
      )
      await add(REQUEST)
      await add(answer(4, tweetDetailFixture))
      expect(later).toEqual([])
      document.dispatchEvent(new Event('DOMContentLoaded'))
      expect(later).toEqual([]) // Storage was slower than the page.
      agreed = true
      await vi.waitFor(() => expect(later).toHaveLength(1))
      readyState.mockRestore()
      vi.unstubAllGlobals()
    })
  })

  it.each(['', 'text', 'json'] as const)(
    'gives a filtered XHR body in the asked type (%s)',
    (responseType) => {
      const page = {
        instructions: [
          {
            type: 'TimelineAddEntries',
            entries: [
              {
                entryId: 'tweet-1',
                content: {
                  itemContent: {
                    tweet_results: { result: { __typename: 'Tweet', rest_id: '1' } },
                  },
                },
              },
            ],
          },
        ],
      }
      class FakeXhr extends EventTarget {
        readyState = 4
        status = 200
        responseType = ''
        open(): void {}
        send(): void {}
        get responseText(): string {
          if (this.responseType === 'json') throw new Error('InvalidStateError')
          return JSON.stringify(page)
        }
        get response(): unknown {
          return this.responseType === 'json' ? page : JSON.stringify(page)
        }
      }
      const target = Object.assign(Object.create(null) as object, {
        document,
        location: window.location,
        fetch: vi.fn(),
        XMLHttpRequest: FakeXhr,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        postMessage: vi.fn(),
        setTimeout: vi.fn(() => 1),
        clearTimeout: vi.fn(),
      }) as unknown as Window
      writeTrustFiltersDataset(document, {
        trusted: true,
        mixed: true,
        distrusted: true,
        none: true,
      })
      const observer = installXIdentityObserver(target)
      const xhr = new FakeXhr() as unknown as XMLHttpRequest
      xhr.open('GET', 'https://x.com/i/api/graphql/abc/HomeTimeline')
      xhr.responseType = responseType
      xhr.send()
      const body = xhr.response as unknown
      expect(typeof body).toBe(responseType === 'json' ? 'object' : 'string')
      const parsed = (
        typeof body === 'string' ? JSON.parse(body) : body
      ) as typeof page
      expect(parsed.instructions[0]!.entries).toEqual([])
      observer.uninstall()
      delete document.documentElement.dataset.attentionxTrustFilters
    },
  )

  it('looks at no answer of X before the user has agreed, and loses none when the yes is late', async () => {
    const answers: Array<{ text: ReturnType<typeof vi.fn>; response: Response }> = []
    const target = Object.assign(Object.create(null) as object, {
      document,
      location: window.location,
      fetch: vi.fn(async () => {
        const response = new Response('{}', { headers: { 'content-type': 'application/json' } })
        const text = vi.fn(() => null)
        // What is read later is the copy. Its body tells whether anybody looked.
        response.clone = () =>
          Object.assign(Object.create(null) as object, {
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            clone() {
              text()
              return new Response('{}')
            },
          }) as Response
        answers.push({ text, response })
        return response
      }),
      XMLHttpRequest: class extends EventTarget {
        open(): void {}
        send(): void {}
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: vi.fn(),
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
      clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
    }) as unknown as Window
    clearConsentDataset(document)
    const observer = installXIdentityObserver(target)
    const url = 'https://x.com/i/api/graphql/abc/TweetDetail'
    await target.fetch(url)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(answers[0]!.text).not.toHaveBeenCalled()
    writeConsentDataset(document)
    await vi.waitFor(() => expect(answers[0]!.text).toHaveBeenCalledOnce())
    observer.uninstall()

    // No yes: after a while nothing is held any more.
    clearConsentDataset(document)
    const later = vi.spyOn(Date, 'now')
    const start = Date.now()
    const second = installXIdentityObserver(target)
    later.mockReturnValue(start + 6_000)
    await target.fetch(url)
    expect(answers[1]!.text).not.toHaveBeenCalled()
    second.uninstall()
    later.mockRestore()
  })
})
