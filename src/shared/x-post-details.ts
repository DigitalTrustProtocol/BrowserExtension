/**
 * What makes a post recognizable: its first lines, its picture, and whom it answers.
 *
 * It is kept in the local database only, and only for posts the user opens or rates. It
 * is never a part of an event, so it never goes to a relay. The picture stays on X: this
 * has its address, and it is gone when X no longer has it.
 */
import { isXNumericId, normalizeObservedHandle } from './observed-x-identity'
import { normalizeXDisplayName } from './x-profile-display'

export const X_POST_TEXT_MAX = 1_000
export const X_POST_MEDIA_MAX = 4
const QUOTED_TEXT_MAX = 280

export interface XPostMedia {
  kind: 'photo' | 'video'
  url: string
}

/** The post inside a post, as much as its small card shows. */
export interface XQuotedPost {
  /** Missing when only the page was read, and it did not say. */
  postId?: string
  authorHandle?: string
  authorTwitterId?: string
  authorName?: string
  text?: string
  media?: XPostMedia[]
}

export interface XPostDetails {
  text?: string
  media?: XPostMedia[]
  /** Handle of the account it answers. */
  replyTo?: string
  quoted?: XQuotedPost
}

const MEDIA_URL =
  /^https:\/\/pbs\.twimg\.com\/(?:media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\/[\w./-]{1,200}(?:\?[\w=&-]{0,80})?$/

/** Keeps the lines of the post, but no empty space, and ends at a word. */
export function capXPostText(text: string, max = X_POST_TEXT_MAX): string {
  const clean = text
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const signs = [...clean]
  if (signs.length <= max) return clean
  const cut = signs.slice(0, max - 1).join('')
  const word = cut.search(/\s\S*$/)
  return `${word > cut.length / 2 ? cut.slice(0, word) : cut}…`
}

/** A small version of the picture. Previews of videos have one size. */
export function xPostMediaPreviewUrl(media: XPostMedia): string {
  if (media.kind !== 'photo') return media.url
  const url = new URL(media.url)
  url.searchParams.set('name', 'small')
  return url.href
}

export function sanitizeXPostDetails(value: unknown): XPostDetails | undefined {
  if (!isRecord(value)) return undefined
  const text = typeof value.text === 'string' ? capXPostText(value.text) : ''
  const media = readMediaList(value.media)
  const quoted = sanitizeXQuotedPost(value.quoted)
  const replyTo =
    typeof value.replyTo === 'string' ? normalizeObservedHandle(value.replyTo) : undefined
  if (!text && media.length === 0 && !replyTo && !quoted) return undefined
  return {
    ...(text ? { text } : {}),
    ...(media.length > 0 ? { media } : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(quoted ? { quoted } : {}),
  }
}

export function sanitizeXQuotedPost(value: unknown): XQuotedPost | undefined {
  if (!isRecord(value)) return undefined
  const text = typeof value.text === 'string' ? capXPostText(value.text, QUOTED_TEXT_MAX) : ''
  const media = readMediaList(value.media)
  // A card without words or a picture shows nothing.
  if (!text && media.length === 0) return undefined
  const handle =
    typeof value.authorHandle === 'string'
      ? normalizeObservedHandle(value.authorHandle)
      : undefined
  const name =
    typeof value.authorName === 'string' ? normalizeXDisplayName(value.authorName) : undefined
  return {
    ...(isXNumericId(value.postId) ? { postId: value.postId } : {}),
    ...(handle ? { authorHandle: handle } : {}),
    ...(isXNumericId(value.authorTwitterId) ? { authorTwitterId: value.authorTwitterId } : {}),
    ...(name ? { authorName: name } : {}),
    ...(text ? { text } : {}),
    ...(media.length > 0 ? { media } : {}),
  }
}

/** The two sources know different things: X's answer, and the page. More text is better. */
export function mergeXPostDetails(
  one: XPostDetails | undefined,
  other: XPostDetails | undefined,
): XPostDetails | undefined {
  if (!one || !other) return one ?? other
  const [text = ''] = [one.text ?? '', other.text ?? ''].sort((a, b) => b.length - a.length)
  const media = one.media ?? other.media
  const replyTo = one.replyTo ?? other.replyTo
  const quoted = one.quoted ?? other.quoted
  return {
    ...(text ? { text } : {}),
    ...(media ? { media } : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(quoted ? { quoted } : {}),
  }
}

/** From the answer of X that brought the post. A long post has all of its text in a note. */
export function xPostDetailsFromTweet(
  tweet: Record<string, unknown>,
  shortText: string | undefined,
): XPostDetails | undefined {
  const legacy = isRecord(tweet.legacy) ? tweet.legacy : {}
  const note = noteOf(tweet)
  const text = note?.text ?? shortText
  return sanitizeXPostDetails({
    text:
      text === undefined
        ? undefined
        : readableText(shownTweetText(tweet, text) ?? '', [legacy.entities, note?.entities]),
    // X itself hides this behind a warning.
    media: legacy.possibly_sensitive === true ? undefined : allMedia(legacy),
    replyTo: legacy.in_reply_to_screen_name,
  })
}

/** Without the names a reply starts with and the link to the picture it ends with. */
export function shownTweetText(
  tweet: Record<string, unknown>,
  text: string | undefined,
): string | undefined {
  const legacy = isRecord(tweet.legacy) ? tweet.legacy : {}
  const range = legacy.display_text_range
  if (text !== undefined && text === legacy.full_text && Array.isArray(range)) {
    const [start, end] = range as unknown[]
    if (typeof start === 'number' && typeof end === 'number' && start < end) {
      return [...text].slice(start, end).join('')
    }
  }
  return text
}

function readableText(text: string, entities: readonly unknown[]): string {
  let shown = text
  const links = entities.flatMap((from) =>
    isRecord(from) && Array.isArray(from.urls) ? (from.urls as unknown[]) : [],
  )
  for (const link of links) {
    if (isRecord(link) && typeof link.url === 'string' && typeof link.display_url === 'string') {
      shown = shown.replaceAll(link.url, link.display_url)
    }
  }
  return shown
    .replace(/https:\/\/t\.co\/\w+/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

function noteOf(
  tweet: Record<string, unknown>,
): { text: string; entities: unknown } | undefined {
  const note = isRecord(tweet.note_tweet) ? tweet.note_tweet : {}
  const results = isRecord(note.note_tweet_results) ? note.note_tweet_results : {}
  const result = isRecord(results.result) ? results.result : {}
  return typeof result.text === 'string' && result.text.trim()
    ? { text: result.text, entities: result.entity_set }
    : undefined
}

function allMedia(legacy: Record<string, unknown>): unknown[] | undefined {
  for (const from of [legacy.extended_entities, legacy.entities]) {
    const media: unknown[] = isRecord(from) && Array.isArray(from.media) ? from.media : []
    if (media.length === 0) continue
    return media.filter(isRecord).map((item) => ({
      kind: item.type === 'photo' ? 'photo' : 'video',
      url: item.media_url_https,
    }))
  }
  return undefined
}

function readMediaList(value: unknown): XPostMedia[] {
  return (Array.isArray(value) ? value : [])
    .flatMap((item) => readMedia(item) ?? [])
    .slice(0, X_POST_MEDIA_MAX)
}

function readMedia(value: unknown): XPostMedia | undefined {
  if (!isRecord(value) || typeof value.url !== 'string' || !MEDIA_URL.test(value.url)) {
    return undefined
  }
  return { kind: value.kind === 'photo' ? 'photo' : 'video', url: value.url }
}

/** X counts its posts in time, since November 2010. */
export function xPostTime(postId: string): number | undefined {
  if (!/^\d{11,24}$/.test(postId)) return undefined
  const id = BigInt(postId)
  return id < 29_700_859_247n ? undefined : Number(id >> 22n) + 1_288_834_974_657
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
