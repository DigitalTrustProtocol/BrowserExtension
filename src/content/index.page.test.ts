/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKGROUND_API_VERSION } from '../shared/contracts'
import { TRUST_GRAPH_UPDATED_MESSAGE } from '../shared/trust-graph-updated'
import { clearConsentDataset, DATA_CONSENT_KEY, readConsentDataset } from '../shared/data-consent'
import { readTrustFiltersDataset, TRUST_FILTERS_DATASET_KEY } from '../shared/trust-filters-dataset'
import { X_AUGMENTATION_FEATURES_KEY } from '../shared/x-augmentation'

type Item = { key: string; subject: { type: string; value: string } }
type Request = { type: string; items?: Item[] }

const POST = '2136484613333627248'
const AUTHOR = 'user:id:11348282'

let resolution: 'trusted' | 'distrusted'
let requests: Request[]
let runtime: {
  id?: string
  sendMessage: ReturnType<typeof vi.fn>
  onMessage: { addListener(listener: (message: unknown) => void): void }
  getURL(path: string): string
}
let messageListeners: Array<(...args: unknown[]) => unknown>
let storageListeners: Array<(changes: unknown, area: string) => void>
let articleObserver: IntersectionObserverCallback | undefined

function trustResult(item: Item) {
  const value = resolution === 'trusted' ? 1 : -1
  return {
    subject: item.subject,
    context: '',
    resolution,
    trust: value === 1 ? 1 : 0,
    distrust: value === 1 ? 0 : 1,
    trustValue: value,
    degree: 2,
    connected: true,
    statements: [],
    paths: [],
    truncated: false,
    computedAt: 0,
    sourceEventIds: [],
    graphVersion: 1,
    followTrustRed: 25,
    followTrustThreshold: 75,
  }
}

function asked(value: string): number {
  return requests.filter(
    (request) =>
      request.type === 'QUERY_TRUST_BATCH' &&
      request.items?.some((item) => item.subject.value === value),
  ).length
}

function show(article: Element, isIntersecting: boolean): void {
  articleObserver?.(
    [{ target: article, isIntersecting } as unknown as IntersectionObserverEntry],
    {} as IntersectionObserver,
  )
}

function scoreText(article: Element): string {
  return (
    article
      .querySelector('[data-attentionx-score]')
      ?.shadowRoot?.querySelector('.score')?.textContent ?? ''
  )
}

/** A post in X's current layout. */
function addPost(postId = POST, handle = 'NASA'): HTMLElement {
  const article = document.createElement('article')
  article.innerHTML = `
    <div>
      <div data-anchor-to-hovered-child="">
        <a href="/${handle}"><div dir="auto">${handle}</div></a>
        <a href="/${handle}"><span dir="ltr">@${handle}</span></a>
      </div>
      <span><a href="/${handle}/status/${postId}">1h</a></span>
    </div>
    <div role="group"><button aria-label="Bookmark"></button></div>
  `
  document.querySelector('main')!.append(article)
  return article
}

const realSetTimeout = globalThis.setTimeout
/** The DOM library reports mutations on a real timer; the rest is fake time. */
async function tick(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 200) {
    await new Promise((resolve) => realSetTimeout(resolve, 5))
    await vi.advanceTimersByTimeAsync(Math.min(left, 200))
  }
}

async function startPage(): Promise<{
  applyIdentityObservations: typeof import('./scanner').applyIdentityObservations
}> {
  await import('./index')
  await tick(1_000)
  return import('./scanner')
}

async function learnAuthor(
  apply: (typeof import('./scanner'))['applyIdentityObservations'],
): Promise<void> {
  apply([
    {
      twitterId: '11348282',
      handle: 'nasa',
      observedAt: 1,
      sourceOperation: 'UserOriginalsTimeline',
    },
  ])
  // What the identity bridge does after it has stored a batch.
  document.querySelector('main')!.append(document.createElement('i'))
  await tick(400)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  vi.resetModules()
  resolution = 'trusted'
  requests = []
  messageListeners = []
  storageListeners = []
  clearConsentDataset(document)
  articleObserver = undefined
  window.history.replaceState({}, '', '/home')
  document.body.innerHTML = '<main></main>'
  runtime = {
    id: 'attention',
    sendMessage: vi.fn(async (request: Request) => {
      requests.push(request)
      const items = request.items ?? []
      return {
        ok: true,
        version: BACKGROUND_API_VERSION,
        data: {
          graphVersion: 1,
          results:
            request.type === 'QUERY_TRUST_BATCH'
              ? Object.fromEntries(items.map((item) => [item.key, trustResult(item)]))
              : {},
        },
      }
    }),
    onMessage: { addListener: (listener) => void messageListeners.push(listener) },
    getURL: (path) => `chrome-extension://attention/${path}`,
  }
  // happy-dom holds observer callbacks weakly only, so a garbage collection
  // would silently end the page scan in the middle of a test.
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
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
  vi.stubGlobal('chrome', {
    runtime,
    storage: {
      local: {
        get: vi.fn(async () => ({ [DATA_CONSENT_KEY]: { version: 1, at: 1 } })),
        set: vi.fn(async () => undefined),
      },
      onChanged: {
        addListener: (listener: (changes: unknown, area: string) => void) =>
          void storageListeners.push(listener),
        removeListener: () => undefined,
      },
    },
  })
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback, options: { root?: null }) {
        // The scanner's observer is the one that names a root.
        if ('root' in options) articleObserver = callback
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  )
})

afterEach(() => {
  delete runtime.id
  vi.advanceTimersByTime(5_000)
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('content script on an X page', () => {
  it('asks for the author when the numeric id arrives after the post is on screen', async () => {
    const { applyIdentityObservations } = await startPage()
    const article = addPost()
    await tick(400)
    show(article, true)
    await tick(200)
    expect(asked(AUTHOR)).toBe(0)

    await learnAuthor(applyIdentityObservations)
    expect(asked(AUTHOR)).toBe(1)
    expect(scoreText(article)).toContain('2°')

    // More passes do not ask again.
    document.querySelector('main')!.append(document.createElement('i'))
    await tick(400)
    expect(asked(AUTHOR)).toBe(1)
  })

  it('shows the new answer on and off screen after a binding or viewer change', async () => {
    const { applyIdentityObservations } = await startPage()
    const onScreen = addPost()
    const scrolledPast = addPost('2136484613333627249', 'SpaceX')
    applyIdentityObservations([
      {
        twitterId: '34743251',
        handle: 'spacex',
        observedAt: 1,
        sourceOperation: 'UserOriginalsTimeline',
      },
    ])
    await learnAuthor(applyIdentityObservations)
    show(onScreen, true)
    show(scrolledPast, true)
    await tick(400)
    show(scrolledPast, false)
    expect(scoreText(scrolledPast)).toContain('Trusted')

    resolution = 'distrusted'
    for (const listener of messageListeners) {
      listener({ type: TRUST_GRAPH_UPDATED_MESSAGE, forPage: true }, {}, () => {})
    }
    await tick(400)
    expect(scoreText(onScreen)).toContain('Distrusted')

    show(scrolledPast, true)
    await tick(400)
    expect(scoreText(scrolledPast)).toContain('Distrusted')
  })

  it.each([undefined, 'ratings'])(
    'forgets the filter verdicts when the graph changes (scope: %s)',
    async (scope) => {
      const resetResolutions = vi.fn()
      vi.doMock('./json-filter-bridge', () => ({
        startJsonTrustFilterBridge: () => ({
          pushConfig: vi.fn(),
          pushResolutions: vi.fn(),
          resetResolutions,
          stop: vi.fn(),
        }),
      }))
      await startPage()
      resetResolutions.mockClear()
      for (const listener of messageListeners) {
        listener(
          { type: TRUST_GRAPH_UPDATED_MESSAGE, forPage: true, scope },
          {},
          () => {},
        )
      }
      await tick(400)
      expect(resetResolutions).toHaveBeenCalled()
      vi.doUnmock('./json-filter-bridge')
    },
  )

  it('keeps trust text on visible posts when a display switch changes', async () => {
    const { applyIdentityObservations } = await startPage()
    const article = addPost()
    await learnAuthor(applyIdentityObservations)
    show(article, true)
    await tick(400)
    expect(scoreText(article)).toContain('2°')

    for (const listener of storageListeners) {
      listener(
        { [X_AUGMENTATION_FEATURES_KEY]: { newValue: { actionIcons: false } } },
        'local',
      )
    }
    await tick(400)
    expect(scoreText(article)).toContain('2°')
  })

  it('reads and sends nothing before the user agrees', async () => {
    vi.mocked(chrome.storage.local.get).mockImplementation(async () => ({}))
    await startPage()
    addPost()
    await tick(6_000)
    expect(runtime.sendMessage).not.toHaveBeenCalled()
    expect(readConsentDataset(document)).toBe(false)
    expect(messageListeners).toHaveLength(0)
    for (const listener of storageListeners) {
      listener({ [DATA_CONSENT_KEY]: { newValue: { version: 1, at: 1 } } }, 'local')
    }
    expect(readConsentDataset(document)).toBe(true)
    await tick(1_000)
    expect(document.querySelector('[data-attentionx-chip]')).not.toBeNull()
  })

  it('keeps the yes on the page when X draws its outermost element again', async () => {
    await startPage()
    expect(readConsentDataset(document)).toBe(true)
    const root = document.documentElement
    while (root.attributes.length > 0) root.removeAttribute(root.attributes[0]!.name)
    expect(readConsentDataset(document)).toBe(false)
    await tick(200)
    expect(readConsentDataset(document)).toBe(true)
  })

  it('has the hide settings as soon as the yes is known, before the first page of X arrives', async () => {
    delete document.documentElement.dataset[TRUST_FILTERS_DATASET_KEY]
    const trustFilters = { trusted: false, mixed: false, distrusted: true, none: false }
    vi.mocked(chrome.storage.local.get).mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                [DATA_CONSENT_KEY]: { version: 1, at: 1 },
                [X_AUGMENTATION_FEATURES_KEY]: { trustFilters },
              }),
            1_000,
          ),
        ),
    )
    await import('./index')
    await tick(1_200)
    expect(readConsentDataset(document)).toBe(true)
    expect(readTrustFiltersDataset(document)).toEqual(trustFilters)
    // Slow storage: let it finish starting. Otherwise it never hears that the test is
    // over, and puts its marks on the posts of the next tests.
    await tick(8_000)
  })

  it('names the signed-in user by number when a narrow page shows no handle', async () => {
    document.cookie = 'twid=u%3D42'
    await startPage()
    const reports = () =>
      requests.filter((request) => request.type === 'REPORT_ACTIVE_X_ACCOUNT')
    await tick(1_000)
    expect(reports()).toEqual([])
    const later = Date.now() + 5_000
    vi.spyOn(Date, 'now').mockReturnValue(later)
    await tick(8_000)
    expect(reports()).toHaveLength(1)
    expect(reports()[0]).toMatchObject({ account: { handle: '', twitterId: '42' } })
    document.cookie = 'twid=; max-age=0'
  })

  it('stops all work and takes its chrome away once the extension is gone', async () => {
    const { applyIdentityObservations } = await startPage()
    const article = addPost()
    await learnAuthor(applyIdentityObservations)
    show(article, true)
    await tick(400)
    expect(article.querySelector('[data-attentionx-chip]')).not.toBeNull()

    delete runtime.id
    await tick(5_000)
    expect(document.querySelector('[data-attentionx-chip]')).toBeNull()
    const before = runtime.sendMessage.mock.calls.length
    addPost('2136484613333627250')
    await tick(10_000)
    expect(document.querySelector('[data-attentionx-chip]')).toBeNull()
    expect(runtime.sendMessage.mock.calls.length).toBe(before)
    expect(vi.getTimerCount()).toBe(0)
  })
})
