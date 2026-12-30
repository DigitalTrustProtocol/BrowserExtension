/**
 * Content-side: merge GraphQL post chrome + DOM headlines, upsert when trusted.
 */

import { BACKGROUND_API_VERSION } from '../shared/contracts'
import {
  mergeXPostChrome,
  parseObservedXPostMessage,
  type XPostChromeInput,
} from '../shared/x-post-chrome'
import { canonicalTwitterPostSubject } from '../shared/x-identity'
import { contextField, trustQueryContextForSubject } from '../shared/trust-context'
import type { TrustQueryResult } from '../graph'
import { ensurePageWorldContentPort } from './page-world-port'
import { descriptorKey, sendMessage, trustStore } from './trust-store'
import { ratingStore } from './rating-store'
import { readPostDetails, readPostHeadline } from './ui/card-title'
import { isXNumericId } from '../shared/observed-x-identity'
import { mergeXPostDetails } from '../shared/x-post-details'

const MAX_PENDING = 400
const UPSERT_COALESCE_MS = 120

const pendingChrome = new Map<string, XPostChromeInput>()
const pendingUpsert = new Map<string, XPostChromeInput>()
/** Records the worker already has. A merge makes a new one, so it is sent. */
let sent = new WeakSet<XPostChromeInput>()
/** Text and picture go to the worker only for posts the user rated or opened. */
const sentDetails = new Set<string>()
let upsertTimer: ReturnType<typeof setTimeout> | undefined
let stopped = false
let unsubscribePort: (() => void) | undefined

function postSubjectKey(postId: string): string {
  const subject = {
    type: 'i' as const,
    value: canonicalTwitterPostSubject(postId),
  }
  return descriptorKey({
    subject,
    ...contextField(trustQueryContextForSubject(subject)),
  })
}

function hasTrustEvidence(result: TrustQueryResult | undefined): boolean {
  if (!result) return false
  if (result.resolution !== 'none') return true
  return result.direct?.value === 1 || result.direct?.value === -1
}

function isRatedByUser(postId: string): boolean {
  return ratingStore.get(postSubjectKey(postId))?.own !== undefined
}

/** What was seen of this post, for the panel that is about to show it. */
export function seenPostChrome(postId: string): XPostChromeInput | undefined {
  return pendingChrome.get(postId)
}

function hasRatingEvidence(postId: string): boolean {
  const result = ratingStore.get(postSubjectKey(postId))
  return (result?.claimCount ?? 0) > 0
}

function keepChrome(next: XPostChromeInput): void {
  const { postId } = next
  const previous = pendingChrome.get(postId)
  if (!previous && pendingChrome.size >= MAX_PENDING) {
    for (const oldest of pendingChrome.keys()) {
      pendingChrome.delete(oldest)
      break
    }
  }
  pendingChrome.set(postId, mergeXPostChrome(previous, next))
}

function scheduleUpsertFlush(): void {
  if (upsertTimer !== undefined || stopped) return
  upsertTimer = setTimeout(() => {
    upsertTimer = undefined
    void flushUpserts()
  }, UPSERT_COALESCE_MS)
}

async function flushUpserts(): Promise<void> {
  if (stopped || pendingUpsert.size === 0) return
  const batch = [...pendingUpsert.values()].slice(0, 40)
  const posts = batch.map((item) => {
    pendingUpsert.delete(item.postId)
    sent.add(item)
    if (item.details && isRatedByUser(item.postId)) {
      sentDetails.add(item.postId)
      return item
    }
    const { details: _unrated, ...rest } = item
    return rest
  })
  try {
    await sendMessage<{ upserted: number }>({
      type: 'UPSERT_X_POST_CHROME',
      version: BACKGROUND_API_VERSION,
      posts,
    })
  } catch (error) {
    for (const item of batch) {
      sent.delete(item)
      sentDetails.delete(item.postId)
    }
    console.info('Attention xPosts chrome upsert failed', error)
  }
  if (pendingUpsert.size > 0) scheduleUpsertFlush()
}

function queueUpsertIfTrusted(postId: string): void {
  if (!isXNumericId(postId)) return
  const result = trustStore.get(postSubjectKey(postId))
  if (!hasTrustEvidence(result) && !hasRatingEvidence(postId)) return
  const chrome = pendingChrome.get(postId) ?? { postId }
  const newlyRated =
    chrome.details !== undefined && !sentDetails.has(postId) && isRatedByUser(postId)
  if (sent.has(chrome) && !newlyRated) return
  pendingUpsert.set(postId, chrome)
  scheduleUpsertFlush()
}

/** The lock beside the name of a protected account. */
function hasLock(article: HTMLElement): boolean {
  return article.querySelector('svg[data-testid="icon-lock"], use[href^="#icon-lock"]') !== null
}

export function noteDomPostChrome(
  postId: string,
  article: HTMLElement,
  author?: { twitterId?: string; handle?: string },
): void {
  if (stopped || !isXNumericId(postId)) return
  // A mounted post's text does not change; skip the DOM read once cached.
  const previous = pendingChrome.get(postId)
  const authorTwitterId = isXNumericId(author?.twitterId)
    ? author.twitterId
    : undefined
  // Every scan pass lands here. Nothing new, so nothing to merge or send.
  if (
    (previous?.headline || previous?.restricted) &&
    (!authorTwitterId || previous.authorTwitterId === authorTwitterId) &&
    (!author?.handle || previous.authorHandle === author.handle)
  ) {
    queueUpsertIfTrusted(postId)
    return
  }
  const closed = previous?.restricted === true || hasLock(article)
  const headline = previous?.headline ?? (closed ? undefined : readPostHeadline(article, postId))
  const details =
    closed || (previous?.role !== undefined && previous.details?.text)
      ? previous?.details
      : mergeXPostDetails(previous?.details, readPostDetails(article))
  const next: XPostChromeInput = {
    postId,
    ...(authorTwitterId ? { authorTwitterId } : {}),
    ...(author?.handle ? { authorHandle: author.handle } : {}),
    ...(headline ? { headline } : {}),
    ...(details ? { details } : {}),
    observedAt: Date.now(),
  }
  keepChrome(next)
  queueUpsertIfTrusted(postId)
}

/** Call when a post trust result arrives (or after publish). */
export function onPostTrustResolved(postId: string): void {
  queueUpsertIfTrusted(postId)
}

export interface PostChromeBridge {
  stop(): void
}

export function startPostChromeBridge(
  options: {
    subscribeInbound?: (handler: (data: unknown) => void) => () => void
  } = {},
): PostChromeBridge {
  stopped = false
  const onInbound = (data: unknown): void => {
    if (stopped) return
    const message = parseObservedXPostMessage(data)
    if (!message) return
    for (const post of message.posts) {
      keepChrome(post)
      queueUpsertIfTrusted(post.postId)
    }
  }

  unsubscribePort = options.subscribeInbound
    ? options.subscribeInbound(onInbound)
    : ensurePageWorldContentPort().subscribe(onInbound)

  return {
    stop() {
      stopped = true
      unsubscribePort?.()
      unsubscribePort = undefined
      if (upsertTimer !== undefined) {
        clearTimeout(upsertTimer)
        upsertTimer = undefined
      }
      pendingChrome.clear()
      sent = new WeakSet()
      sentDetails.clear()
      pendingUpsert.clear()
    },
  }
}
