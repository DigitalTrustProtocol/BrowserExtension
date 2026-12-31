/**
 * Looks once in each page load whether Attention still finds what it needs on X. It reads
 * a few counts that are there anyway, and asks the page only when no post was found.
 * Two page loads in a row with a fault lead to a notice in the panel: `page-fault.ts`.
 */

import type { PageFault } from '../shared/page-fault'

/** X has drawn its page by then, also on a slow connection. */
export const PAGE_CHECK_MS = 10_000
/** Again after this time when the page had no posts, or when it had a fault. */
export const PAGE_CHECK_AGAIN_MS = 30_000
const MAX_CHECKS = 20
/** Fewer posts say nothing: one can be an ad, or deleted. */
const ENOUGH_POSTS = 3

export interface PageFacts {
  /** Posts that were recognized and are in the page. */
  posts: number
  /** Those whose author is known, so that a pill can be shown. */
  withAuthor: number
  /** Marks that should be in the page, and those that are. */
  pills: { wanted: number; placed: number }
  stars: { wanted: number; placed: number }
  /** Different posts that the page links to with their time. Only asked without `posts`. */
  linkedPosts: () => number
}

const mostlyMissing = (there: number, wanted: number): boolean =>
  wanted >= ENOUGH_POSTS && there * 4 < wanted

/** Undefined when the page does not tell, for example the settings of X. */
export function judgePage(facts: PageFacts): PageFault | 'ok' | undefined {
  if (facts.posts === 0) return facts.linkedPosts() >= ENOUGH_POSTS ? 'posts' : undefined
  if (facts.posts < ENOUGH_POSTS) return undefined
  if (mostlyMissing(facts.withAuthor, facts.posts)) return 'accounts'
  for (const { wanted, placed } of [facts.pills, facts.stars]) {
    if (mostlyMissing(placed, wanted)) return 'marks'
  }
  return 'ok'
}

/** A link with a time in it is the date of a post. The pictures of a profile have none. */
export function countLinkedPosts(root: ParentNode): number {
  const ids = new Set<string>()
  for (const time of root.querySelectorAll('a[href*="/status/"] time')) {
    const id = /\/status\/(\d+)/.exec(time.closest('a')?.getAttribute('href') ?? '')?.[1]
    if (id) ids.add(id)
  }
  return ids.size
}

export function startPageCheck(options: {
  /** Undefined while Attention is switched off for the page. */
  facts: () => PageFacts | undefined
  report: (result: PageFault | 'ok') => void
}): { stop(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  let checks = 0
  let reported: PageFault | 'ok' | undefined

  const check = (): void => {
    timer = undefined
    // Browsers hold back a page that nobody sees.
    if (document.hidden) {
      document.addEventListener('visibilitychange', onVisible, { once: true })
      return
    }
    checks += 1
    const facts = options.facts()
    const result = facts && judgePage(facts)
    if (result && result !== reported) {
      // One page load counts as one fault, whichever it is. It can only get better.
      if (result === 'ok' || reported === undefined) options.report(result)
      reported = result
    }
    if (result !== 'ok' && checks < MAX_CHECKS) timer = setTimeout(check, PAGE_CHECK_AGAIN_MS)
  }
  const onVisible = (): void => {
    timer = setTimeout(check, PAGE_CHECK_MS)
  }

  timer = setTimeout(check, PAGE_CHECK_MS)
  return {
    stop() {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    },
  }
}
