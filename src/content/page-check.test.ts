/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  countLinkedPosts,
  judgePage,
  PAGE_CHECK_AGAIN_MS,
  PAGE_CHECK_MS,
  startPageCheck,
  type PageFacts,
} from './page-check'

const all = (n: number) => ({ wanted: n, placed: n })
const facts = (extra: Partial<PageFacts> = {}): PageFacts => ({
  posts: 8,
  withAuthor: 8,
  pills: all(8),
  stars: all(8),
  linkedPosts: () => 0,
  ...extra,
})

describe('judgePage', () => {
  it('is content when the marks are there, also with an ad or two without', () => {
    expect(judgePage(facts())).toBe('ok')
    expect(judgePage(facts({ withAuthor: 6, stars: { wanted: 7, placed: 5 } }))).toBe('ok')
  })

  it('tells what is missing', () => {
    // As at the end of December 2026: the user had rested the mouse on one author.
    expect(judgePage(facts({ withAuthor: 1 }))).toBe('accounts')
    expect(judgePage(facts({ pills: { wanted: 8, placed: 0 } }))).toBe('marks')
    expect(judgePage(facts({ stars: { wanted: 8, placed: 1 } }))).toBe('marks')
    expect(judgePage(facts({ posts: 0, linkedPosts: () => 5 }))).toBe('posts')
  })

  it('says nothing about a page that does not tell', () => {
    expect(judgePage(facts({ posts: 0 }))).toBeUndefined()
    expect(judgePage(facts({ posts: 2, withAuthor: 0 }))).toBeUndefined()
  })

  it('expects no marks that the user has switched off', () => {
    expect(judgePage(facts({ pills: all(0), stars: all(0) }))).toBe('ok')
  })

  it('reads the page only when no post was found', () => {
    const linkedPosts = vi.fn(() => 9)
    judgePage(facts({ linkedPosts }))
    expect(linkedPosts).not.toHaveBeenCalled()
  })
})

describe('countLinkedPosts', () => {
  it('counts dates of posts, and no pictures of a profile', () => {
    document.body.innerHTML = `
      <a href="/a/status/1"><time>1h</time></a><a href="https://x.com/a/status/1"><time>1h</time></a>
      <a href="/b/status/2"><time>2h</time></a><a href="/c/status/3/photo/1"><img></a><time>3h</time>`
    expect(countLinkedPosts(document)).toBe(2)
  })
})

describe('startPageCheck', () => {
  let now: PageFacts | undefined
  let report: ReturnType<typeof vi.fn<(result: string) => void>>
  let hidden: boolean

  beforeEach(() => {
    vi.useFakeTimers()
    now = facts()
    report = vi.fn<(result: string) => void>()
    hidden = false
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  const start = () => startPageCheck({ facts: () => now, report })

  it('looks once when all is well', () => {
    const read = vi.fn(() => now)
    startPageCheck({ facts: read, report })
    vi.advanceTimersByTime(PAGE_CHECK_MS + PAGE_CHECK_AGAIN_MS * 40)
    expect(report.mock.calls).toEqual([['ok']])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('reports a fault once, and takes it back when the page was only slow', () => {
    now = facts({ withAuthor: 0 })
    start()
    vi.advanceTimersByTime(PAGE_CHECK_MS + PAGE_CHECK_AGAIN_MS * 2)
    now = facts({ pills: { wanted: 8, placed: 0 } })
    vi.advanceTimersByTime(PAGE_CHECK_AGAIN_MS)
    expect(report.mock.calls).toEqual([['accounts']])
    now = facts()
    vi.advanceTimersByTime(PAGE_CHECK_AGAIN_MS * 5)
    expect(report.mock.calls).toEqual([['accounts'], ['ok']])
  })

  it('waits until the user sees the page', () => {
    hidden = true
    start()
    vi.advanceTimersByTime(PAGE_CHECK_MS * 10)
    expect(report).not.toHaveBeenCalled()
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(PAGE_CHECK_MS)
    expect(report).toHaveBeenCalledTimes(1)
  })

  it('looks again on a page without posts, and stops in the end', () => {
    const read = vi.fn(() => undefined)
    startPageCheck({ facts: read, report })
    vi.advanceTimersByTime(PAGE_CHECK_MS + PAGE_CHECK_AGAIN_MS * 100)
    expect(read.mock.calls.length).toBe(20)
    expect(vi.getTimerCount()).toBe(0)
    const stopped = start()
    stopped.stop()
    expect(vi.getTimerCount()).toBe(0)
    expect(report).not.toHaveBeenCalled()
  })
})
