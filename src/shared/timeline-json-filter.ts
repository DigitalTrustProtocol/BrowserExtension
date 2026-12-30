/**
 * Timeline GraphQL JSON filtering.
 * Hide toggles remove matching entries before X renders.
 */

import {
  TRUST_FILTER_RESOLUTIONS,
  anyTrustFilterActive,
  type TrustFilters,
  type TrustFilterResolution,
} from './x-augmentation'
import {
  DEFAULT_FOLLOW_TRUST_BAND,
  resolutionFromPercent,
  type FollowTrustBand,
} from './wot-follow-trust-threshold'

export type JsonTrustResolution = TrustFilterResolution

/** A quick look at the text, before it is unpacked. */
export function mayBeFeed(text: string): boolean {
  return text.includes('"entries"') && text.includes('tweet_results')
}

/**
 * A list of posts, by what it holds. A post with its answers is a list of the same shape,
 * but there nothing is hidden: the opened post itself could go.
 */
export function isFeedPayload(payload: unknown): boolean {
  const data = isRecord(payload) && isRecord(payload.data) ? payload.data : payload
  if (isRecord(data) && Object.keys(data).some((key) => /conversation/i.test(key))) return false
  let posts = false
  let conversation = false
  visitTimelineEntries(payload, (entry) => {
    const id = isRecord(entry) && typeof entry.entryId === 'string' ? entry.entryId : ''
    if (/^conversationthread-/i.test(id)) conversation = true
    if (!posts && readTimelineEntryTweetRef(entry)?.postId) posts = true
    return 'keep'
  })
  return posts && !conversation
}

/** True when any hide toggle is on. */
export function anyHideTrustFilterActive(filters: TrustFilters): boolean {
  return anyTrustFilterActive(filters)
}

export function anyJsonTimelineFilterActive(filters: TrustFilters): boolean {
  return anyHideTrustFilterActive(filters)
}

function isFilterResolution(
  value: string | undefined,
): value is TrustFilterResolution {
  return (
    value === 'trusted' ||
    value === 'mixed' ||
    value === 'distrusted' ||
    value === 'none'
  )
}

/**
 * Whether a timeline item should be stripped from GraphQL JSON.
 * Hidden when the author or post resolution toggle is on. "No evidence" needs
 * more: the author was looked up and has none, and no rating is known for the
 * post. An author we have not looked up yet is kept. Ads always pass.
 */
export function shouldHideTimelineJsonItem(options: {
  filters: TrustFilters
  authorResolution?: string
  postResolution?: string
  promoted: boolean
}): boolean {
  if (options.promoted) return false

  const { filters, authorResolution: author, postResolution: post } = options
  if (isFilterResolution(author) && author !== 'none' && filters[author]) {
    return true
  }
  if (isFilterResolution(post) && post !== 'none' && filters[post]) {
    return true
  }
  return (
    filters.none &&
    author === 'none' &&
    (post === undefined || post === 'none')
  )
}

export interface TimelineTweetRef {
  postId?: string
  userId?: string
  promoted: boolean
  displayName?: string
  handle?: string
  /** The post inside a repost. The author above is who reposted it. */
  original?: TimelineTweetRef
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function coerceId(value: unknown): string | undefined {
  if (typeof value === 'string' && /^\d{1,24}$/.test(value)) return value
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return String(value)
  }
  return undefined
}

function unwrapTweetResult(result: unknown): Record<string, unknown> | undefined {
  if (!isRecord(result)) return undefined
  if (result.__typename === 'TweetWithVisibilityResults' && isRecord(result.tweet)) {
    return result.tweet
  }
  if (result.__typename === 'Tweet' || coerceId(result.rest_id)) {
    return result
  }
  if (isRecord(result.tweet)) return unwrapTweetResult(result.tweet)
  return result
}

function readUserIdFromTweet(tweet: Record<string, unknown>): string | undefined {
  const core = isRecord(tweet.core) ? tweet.core : undefined
  const userResults = isRecord(core?.user_results)
    ? core.user_results
    : isRecord(core?.user_result)
      ? core.user_result
      : undefined
  const user = isRecord(userResults?.result) ? userResults.result : undefined
  if (!user) return undefined
  return coerceId(user.rest_id)
}

function readUserProfileFromTweet(tweet: Record<string, unknown>): {
  userId?: string
  displayName?: string
  handle?: string
} {
  const core = isRecord(tweet.core) ? tweet.core : undefined
  const userResults = isRecord(core?.user_results)
    ? core.user_results
    : isRecord(core?.user_result)
      ? core.user_result
      : undefined
  const user = isRecord(userResults?.result) ? userResults.result : undefined
  if (!user) return {}
  const legacy = isRecord(user.legacy) ? user.legacy : undefined
  const core2 = isRecord(user.core) ? user.core : undefined
  const displayName =
    (typeof legacy?.name === 'string' && legacy.name) ||
    (typeof core2?.name === 'string' && core2.name) ||
    undefined
  const screen =
    (typeof legacy?.screen_name === 'string' && legacy.screen_name) ||
    (typeof core2?.screen_name === 'string' && core2.screen_name) ||
    undefined
  return {
    userId: coerceId(user.rest_id),
    ...(displayName ? { displayName } : {}),
    ...(screen ? { handle: screen } : {}),
  }
}

function readTweetRefFromTweetResults(tweetResults: unknown): TimelineTweetRef | undefined {
  if (!isRecord(tweetResults)) return undefined
  const tweet = unwrapTweetResult(tweetResults.result)
  if (!tweet) return undefined
  const profile = readUserProfileFromTweet(tweet)
  const legacy = isRecord(tweet.legacy) ? tweet.legacy : undefined
  const original = readTweetRefFromTweetResults(
    tweet.retweeted_status_result ?? legacy?.retweeted_status_result,
  )
  return {
    postId: coerceId(tweet.rest_id) ?? coerceId(isRecord(tweet.legacy) ? tweet.legacy.id_str : undefined),
    userId: profile.userId ?? readUserIdFromTweet(tweet),
    promoted: false,
    ...(profile.displayName ? { displayName: profile.displayName } : {}),
    ...(profile.handle ? { handle: profile.handle } : {}),
    ...(original ? { original } : {}),
  }
}

function nodeHasPromotedMetadata(node: unknown, depth = 0): boolean {
  if (depth > 12 || node == null) return false
  if (Array.isArray(node)) {
    return node.some((item) => nodeHasPromotedMetadata(item, depth + 1))
  }
  if (!isRecord(node)) return false
  if ('promotedMetadata' in node && node.promotedMetadata != null) return true
  if (typeof node.entryId === 'string') {
    const id = node.entryId.toLowerCase()
    if (id.startsWith('promoted-') || id.includes('-promoted')) return true
  }
  // Shallow check of common nests only (avoid full DFS cost).
  for (const key of ['content', 'itemContent', 'item', 'items']) {
    if (key in node && nodeHasPromotedMetadata(node[key], depth + 1)) return true
  }
  return false
}

/** Pull the primary tweet ref from a URT timeline entry. */
export function readTimelineEntryTweetRef(entry: unknown): TimelineTweetRef | undefined {
  if (!isRecord(entry)) return undefined
  const promoted = nodeHasPromotedMetadata(entry)
  const content = isRecord(entry.content) ? entry.content : undefined
  if (!content) return undefined

  // Single item
  const itemContent = isRecord(content.itemContent) ? content.itemContent : undefined
  if (itemContent) {
    const ref = readTweetRefFromTweetResults(itemContent.tweet_results)
    if (ref) return { ...ref, promoted: promoted || ref.promoted }
  }

  // Module with items (conversation / carousel)
  const items = content.items
  if (Array.isArray(items) && items.length > 0) {
    for (const raw of items) {
      if (!isRecord(raw)) continue
      const item = isRecord(raw.item) ? raw.item : raw
      const moduleItemContent = isRecord(item.itemContent) ? item.itemContent : undefined
      const ref = moduleItemContent
        ? readTweetRefFromTweetResults(moduleItemContent.tweet_results)
        : undefined
      if (ref?.postId || ref?.userId) {
        return { ...ref, promoted: promoted || ref.promoted }
      }
    }
  }

  return promoted ? { promoted: true } : undefined
}

export function isTimelineCursorEntry(entry: unknown): boolean {
  if (!isRecord(entry)) return false
  const entryId = typeof entry.entryId === 'string' ? entry.entryId : ''
  if (entryId.startsWith('cursor-')) return true
  const content = isRecord(entry.content) ? entry.content : undefined
  const typename = typeof content?.__typename === 'string' ? content.__typename : ''
  return typename === 'TimelineTimelineCursor'
}

export interface JsonFilterResolutionMap {
  /** `user:<twitterId>` / `post:<postId>` → resolution */
  [key: string]: JsonTrustResolution | undefined
}

export function resolutionKey(kind: 'user' | 'post', id: string): string {
  return `${kind}:${id}`
}

function isJsonTrustResolution(value: unknown): value is JsonTrustResolution {
  return (
    value === 'trusted' ||
    value === 'mixed' ||
    value === 'distrusted' ||
    value === 'none'
  )
}

/**
 * Post hide bucket: rating score vs the follow-trust band when a
 * rating exists; otherwise kind 37909 trust resolution.
 */
export function postTimelineFilterResolution(options: {
  ratingScore?: number | null
  ratingBand?: FollowTrustBand
  trustResolution?: JsonTrustResolution
}): JsonTrustResolution {
  if (options.ratingScore != null) {
    return resolutionFromPercent(
      options.ratingScore,
      options.ratingBand ?? DEFAULT_FOLLOW_TRUST_BAND,
    )
  }
  return options.trustResolution ?? 'none'
}

export function mergeTimelineJsonFilterResolutions(options: {
  subjects: Array<{ kind: 'user' | 'post'; id: string }>
  trustByKey: Record<string, { resolution?: string } | undefined>
  ratingByKey: Record<
    string,
    | {
        averageScore: number | null
        followTrustRed: number
        followTrustThreshold: number
      }
    | undefined
  >
}): Record<string, JsonTrustResolution> {
  const resolutions: Record<string, JsonTrustResolution> = {}
  for (const subject of options.subjects) {
    const key = resolutionKey(subject.kind, subject.id)
    const trustResolution = isJsonTrustResolution(
      options.trustByKey[key]?.resolution,
    )
      ? options.trustByKey[key]!.resolution
      : undefined
    if (subject.kind === 'user') {
      if (trustResolution) resolutions[key] = trustResolution
      continue
    }
    const rating = options.ratingByKey[key]
    if (!rating && !trustResolution) continue
    resolutions[key] = postTimelineFilterResolution({
      ...(rating
        ? {
            ratingScore: rating.averageScore,
            ratingBand: {
              red: rating.followTrustRed,
              green: rating.followTrustThreshold,
            },
          }
        : {}),
      ...(trustResolution ? { trustResolution } : {}),
    })
  }
  return resolutions
}

export function collectTimelineTweetSubjects(payload: unknown): Array<{
  kind: 'user' | 'post'
  id: string
}> {
  const found = new Map<string, { kind: 'user' | 'post'; id: string }>()
  const add = (ref: TimelineTweetRef): void => {
    if (ref.userId) found.set(resolutionKey('user', ref.userId), { kind: 'user', id: ref.userId })
    if (ref.postId) found.set(resolutionKey('post', ref.postId), { kind: 'post', id: ref.postId })
  }
  const originals: TimelineTweetRef[] = []
  visitTimelineEntries(payload, (entry) => {
    if (isTimelineCursorEntry(entry)) return 'keep'
    const ref = readTimelineEntryTweetRef(entry)
    if (!ref || ref.promoted) return 'keep'
    add(ref)
    if (ref.original) originals.push(ref.original)
    return 'keep'
  })
  // Last, as a request has a limit.
  originals.forEach(add)
  return [...found.values()]
}

/**
 * Hide-strip matching organic tweets. A missing resolution stays missing.
 */
export function processTimelineGraphqlPayload(
  payload: unknown,
  options: {
    filters: TrustFilters
    resolutions: JsonFilterResolutionMap
    /** The signed-in X user, whose own posts always stay. */
    viewerId?: string
  },
): {
  payload: unknown
  removed: number
} {
  if (!anyHideTrustFilterActive(options.filters)) {
    return {
      payload,
      removed: 0,
    }
  }

  const stripAllOrganic = hidesAllOrganicTimelineItems(options.filters)
  const working = structuredClone(payload)
  let removed = 0

  const hides = (ref: TimelineTweetRef, filters: TrustFilters): boolean =>
    shouldHideTimelineJsonItem({
      filters,
      authorResolution: ref.userId
        ? options.resolutions[resolutionKey('user', ref.userId)]
        : undefined,
      postResolution: ref.postId
        ? options.resolutions[resolutionKey('post', ref.postId)]
        : undefined,
      promoted: false,
    })
  const isOwn = (ref: TimelineTweetRef): boolean =>
    options.viewerId !== undefined && ref.userId === options.viewerId
  // Nothing known about the original is no reason to hide what somebody reposts.
  const originalFilters = { ...options.filters, none: false }

  const decide = (entry: unknown): 'keep' | 'remove' => {
    if (isTimelineCursorEntry(entry)) return 'keep'
    const ref = readTimelineEntryTweetRef(entry)
    if (!ref) return 'keep'
    if (ref.promoted || isOwn(ref)) return 'keep'

    if (stripAllOrganic) {
      removed += 1
      return 'remove'
    }
    const { original } = ref
    if (
      hides(ref, options.filters) ||
      (original && !isOwn(original) && hides(original, originalFilters))
    ) {
      removed += 1
      return 'remove'
    }
    return 'keep'
  }

  visitTimelineEntries(working, decide)

  return {
    payload: working,
    removed,
  }
}

/**
 * Returns a deep-cloned payload with matching tweet entries removed.
 * Cursor / promoted entries are always kept, and kept as X sent them.
 */
export function filterTimelineGraphqlPayload(
  payload: unknown,
  options: {
    filters: TrustFilters
    resolutions: JsonFilterResolutionMap
  },
): { payload: unknown; removed: number } {
  const result = processTimelineGraphqlPayload(payload, options)
  return { payload: result.payload, removed: result.removed }
}

/**
 * True when every resolution dropdown is Hide all — every organic tweet can be
 * stripped without waiting on trust resolve.
 */
export function hidesAllOrganicTimelineItems(filters: TrustFilters): boolean {
  return TRUST_FILTER_RESOLUTIONS.every((key) => filters[key])
}

type EntryDecision = 'keep' | 'remove'

function visitTimelineEntries(
  root: unknown,
  decide: (entry: unknown) => EntryDecision,
): void {
  const stack: unknown[] = [root]
  let steps = 0
  while (stack.length > 0 && steps < 30_000) {
    steps += 1
    const node = stack.pop()
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item)
      continue
    }
    if (!isRecord(node)) continue

    if (Array.isArray(node.entries)) {
      const next: unknown[] = []
      for (const entry of node.entries) {
        if (decide(entry) === 'keep') next.push(entry)
      }
      node.entries = next
    }

    if (Array.isArray(node.instructions)) {
      for (const inst of node.instructions) stack.push(inst)
    }
    for (const key of Object.keys(node)) {
      if (key === 'entries') continue
      const value = node[key]
      if (value && typeof value === 'object') stack.push(value)
    }
  }
}

