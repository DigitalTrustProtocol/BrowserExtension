import {
  isXNumericId,
  normalizeObservedHandle,
  type ObservedXIdentity,
} from '../shared/observed-x-identity'
import {
  canonicalTwitterPostUrl,
  canonicalTwitterProfileId,
  canonicalTwitterProfileUrl,
} from '../shared/x-identity'
import { seenPostsOf } from './seen-posts'
import {
  findPromotedPost,
  mediaNames,
  mergePromotedPosts,
  postTextKey,
  type PromotedPost,
} from '../shared/promoted-post'
import type { ArticleTargets, ObservedIdentityLookup } from './types'

export const ARTICLE_SELECTOR = [
  'article[data-tweet-id]',
  'article[data-testid="tweet"]',
  'div[data-testid="tweet"]',
  'article[itemtype="https://schema.org/SocialMediaPosting"]',
  // Current Home timeline articles have no testid and no schema type.
  // A status permalink is the stable hook.
  'article:has(a[href*="/status/"])',
  // An ad has none. Its action row has the same icons as every post.
  'article:has(use[href^="#icon-reply"])',
  'article:has(use[href^="#icon-heart"])',
].join(', ')

/** First-path segments that are never profile handles on x.com. */
export const X_RESERVED_PATH_SEGMENTS = new Set([
  'jobs',
  'home',
  'explore',
  'search',
  'notifications',
  'messages',
  'settings',
  'i',
  'compose',
  'intent',
  'share',
  'hashtag',
  'login',
  'signup',
  'logout',
  'tos',
  'privacy',
])

/** Profile tabs under `/<handle>/…` (posts tab is `/<handle>` only). */
export const PROFILE_TAB_SEGMENTS = new Set([
  'with_replies',
  'media',
  'likes',
  'highlights',
  'articles',
  'followers',
  'following',
  'verified_followers',
  'affiliates',
  'subscriptions',
])

export const identitiesByHandle = new Map<string, ObservedIdentityLookup>()
export const identitiesByPostId = new Map<string, ObservedIdentityLookup>()
/** Ads by the handle of their author. */
export const promotedByHandle = new Map<string, PromotedPost[]>()

/** Far more than one session scrolls past. The oldest entry goes first. */
const MAX_KNOWN_IDENTITIES = 5_000

function remember<T>(
  map: Map<string, T>,
  key: string,
  lookup: T,
): void {
  map.delete(key)
  map.set(key, lookup)
  if (map.size <= MAX_KNOWN_IDENTITIES) return
  for (const oldest of map.keys()) {
    map.delete(oldest)
    break
  }
}

function metaContent(root: ParentNode, selector: string): string | undefined {
  return root.querySelector<HTMLMetaElement>(selector)?.content || undefined
}

export function selectTwitterId(
  postId: string,
  handle: string,
  domTwitterId: string | undefined,
  byHandle: ReadonlyMap<string, ObservedIdentityLookup> = identitiesByHandle,
  byPostId: ReadonlyMap<string, ObservedIdentityLookup> = identitiesByPostId,
): string | undefined {
  const normalizedHandle = normalizeObservedHandle(handle)
  if (!isXNumericId(postId) || !normalizedHandle) return domTwitterId
  const postIdentity = byPostId.get(postId)

  return (
    (postIdentity?.handle === normalizedHandle
      ? postIdentity.twitterId
      : undefined) ??
    byHandle.get(normalizedHandle)?.twitterId ??
    domTwitterId
  )
}

export function applyIdentityObservations(
  observations: readonly ObservedXIdentity[],
): boolean {
  if (observations.length === 0) return false

  for (const observation of observations) {
    const lookup = {
      twitterId: observation.twitterId,
      handle: observation.handle,
      observedAt: observation.observedAt,
    }
    const previousHandle = identitiesByHandle.get(observation.handle)
    if (
      !previousHandle ||
      observation.observedAt >= previousHandle.observedAt
    ) {
      remember(identitiesByHandle, observation.handle, lookup)
    }

    if (observation.promoted) {
      remember(
        promotedByHandle,
        observation.handle,
        mergePromotedPosts(promotedByHandle.get(observation.handle), observation.promoted),
      )
    }

    for (const postId of observation.postIds ?? []) {
      const previousPost = identitiesByPostId.get(postId)
      if (!previousPost || observation.observedAt >= previousPost.observedAt) {
        remember(identitiesByPostId, postId, lookup)
      }
    }
  }

  return true
}

/**
 * Fill a missing handle→twitterId mapping from a public DOM identity
 * (UserCell / HoverCard Follow or Subscribe testid). Does not overwrite a page-world
 * observation already in the map.
 */
export function rememberObservedHandle(
  handle: string,
  twitterId: string,
  observedAt = Math.floor(Date.now() / 1000),
): boolean {
  const normalized = normalizeObservedHandle(handle)
  if (!normalized || !isXNumericId(twitterId)) return false
  if (identitiesByHandle.has(normalized)) return false
  remember(identitiesByHandle, normalized, {
    twitterId,
    handle: normalized,
    observedAt,
  })
  return true
}

/** Parses `/handle/status/id` from relative or absolute X status URLs. */
export function parseStatusHref(
  href: string | null | undefined,
): { handle: string; postId: string } | undefined {
  if (!href) return undefined
  let path = href
  try {
    if (/^https?:\/\//i.test(href)) {
      path = new URL(href).pathname
    }
  } catch {
    return undefined
  }
  const match = path.match(
    /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,24})(?:$|[/?#])/i,
  )
  if (!match?.[1] || !match[2]) return undefined
  const handle = normalizeObservedHandle(match[1])
  if (!handle || !isXNumericId(match[2])) return undefined
  return { handle, postId: match[2] }
}

export function parseStatusPathname(
  pathname = typeof location !== 'undefined' ? location.pathname : '',
): { handle: string; postId: string } | undefined {
  return parseStatusHref(pathname)
}

/**
 * Parses a profile href (`/handle` or `https://x.com/handle`) into a handle.
 * Rejects status URLs, reserved paths, and multi-segment app routes.
 */
export function parseProfileHref(
  href: string | null | undefined,
): string | undefined {
  if (!href) return undefined
  let path = href
  try {
    if (/^https?:\/\//i.test(href)) {
      path = new URL(href).pathname
    }
  } catch {
    return undefined
  }
  if (/\/status\//i.test(path)) return undefined
  const match = path.match(/^\/([A-Za-z0-9_]{1,15})\/?$/i)
  if (!match?.[1]) return undefined
  const handle = normalizeObservedHandle(match[1])
  if (!handle || X_RESERVED_PATH_SEGMENTS.has(handle)) return undefined
  return handle
}

/**
 * Profile handle from the current path, including profile tabs such as
 * `/nasa/with_replies` and `/nasa/media`. Returns undefined on status URLs,
 * reserved routes, and non-profile paths.
 */
export function profileHandleFromPathname(
  pathname = typeof location !== 'undefined' ? location.pathname : '',
): string | undefined {
  if (/^\/[^/]+\/status\/\d+/i.test(pathname)) return undefined

  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 0) return undefined

  const first = normalizeObservedHandle(segments[0]!)
  if (!first || X_RESERVED_PATH_SEGMENTS.has(first)) return undefined

  if (segments.length === 1) return first

  if (
    segments.length === 2 &&
    PROFILE_TAB_SEGMENTS.has(segments[1]!.toLowerCase())
  ) {
    return first
  }

  return undefined
}

/**
 * True when `node` sits in an `<article>` nested under `root`.
 * Quote posts are their own articles; the parent must not read their
 * links, action bar, or bookmark.
 */
function inNestedArticle(node: Element, root: ParentNode): boolean {
  if (!(root instanceof Element)) return false
  const owner = node.closest('article')
  if (!owner || owner === root) return false
  return root.contains(owner)
}

/** Profile anchors inside a root (excludes status / reserved routes). */
export function collectProfileLinks(
  root: ParentNode,
  limit = 12,
): HTMLAnchorElement[] {
  const out: HTMLAnchorElement[] = []
  for (const link of root.querySelectorAll<HTMLAnchorElement>(
    'a[href^="/"], a[href*="://"]',
  )) {
    if (inNestedArticle(link, root)) continue
    if (!parseProfileHref(link.getAttribute('href'))) continue
    out.push(link)
    if (out.length >= limit) break
  }
  return out
}

export interface ArticleParseContext {
  /**
   * On the page of one post, the article of that post, looked up once per scan pass.
   * `null` means "looked, none"; `undefined` (or no context) looks it up again.
   */
  openedArticle?: HTMLElement | null
}

/** Without the time of a post that is quoted: that is inside the card of that post. */
function ownTimes(article: HTMLElement): Element[] {
  return [...article.querySelectorAll('time')].filter((time) => {
    if (inNestedArticle(time, article)) return false
    const card = time.closest('[role="link"]:not(a)')
    return !card || card === article || !article.contains(card)
  })
}

/**
 * The link to the post itself is the one on its time. Others lead to posts it quotes,
 * mentions, or answers.
 */
function ownPermalink(
  article: HTMLElement,
): { handle: string; postId: string } | undefined {
  for (const time of ownTimes(article)) {
    const own = parseStatusHref(time.closest('a')?.getAttribute('href'))
    if (own) return own
  }
  return undefined
}

/**
 * The page of one post begins with the posts it answers. So the opened one is the one
 * whose time links to this page, or else the first that has no such link at all.
 */
export function findOpenedArticle(): HTMLElement | undefined {
  const page = parseStatusPathname()
  if (!page) return undefined
  let first: HTMLElement | undefined
  for (const article of document.querySelectorAll<HTMLElement>(ARTICLE_SELECTOR)) {
    const own = ownPermalink(article)
    if (own?.postId === page.postId) return article
    if (first || own || article.parentElement?.closest('article')) continue
    // An ad has no such link either, and X takes the opened post away on a long scroll.
    const advertiser = adAuthor(article)
    if (!advertiser || advertiser === page.handle) first = article
  }
  return first
}

function promotedPostOf(article: HTMLElement, handle: string): string | undefined {
  const pictures = [...article.querySelectorAll('img, video, [style*="pbs.twimg.com"]')]
    .filter((element) => !inNestedArticle(element, article))
    .map((element) =>
      ['src', 'poster', 'style'].map((name) => element.getAttribute(name) ?? '').join(' '),
    )
  const looks = { text: article.textContent ?? '', media: mediaNames(pictures.join(' ')) }
  const ads = findPromotedPost(promotedByHandle.get(handle) ?? [], looks, true)
  if (ads) return ads
  // In case X marks its ads in another way: every post of the account that was seen.
  const seen = seenPostsOf(handle).map(({ postId, details }) => ({
    postId,
    textKey: postTextKey(details?.text ?? ''),
    media: mediaNames((details?.media ?? []).map(({ url }) => url).join(' ')),
  }))
  return findPromotedPost(seen, looks, false)
}

/** The handle of who pays, or undefined when the article is not an ad. */
function adAuthor(article: HTMLElement): string | undefined {
  if (article.dataset.tweetId || ownTimes(article).length > 0) return undefined
  if (article.querySelector('meta[itemprop="identifier"]')) return undefined
  const nameRow = findAuthorNameRow(article)
  if (!nameRow || !findPostActionBar(article)) return undefined
  return collectProfileLinks(nameRow, 1)
    .map((link) => parseProfileHref(link.getAttribute('href')))
    .find(Boolean)
}

/**
 * An ad: X writes "Ad" where the time and the link to the post would be. The author
 * stands on it as on every post. A link in its text can lead to somebody else's post, so
 * only one of the author counts. Without it, X's answer knows which post it is.
 */
function parseAd(
  article: HTMLElement,
  statusLinks: readonly { handle: string; postId: string }[],
): ArticleTargets | undefined {
  const handle = adAuthor(article)
  if (!handle) return undefined
  const postId =
    statusLinks.find((link) => link.handle === handle)?.postId ??
    promotedPostOf(article, handle)
  return targetsOf(postId, handle, identitiesByHandle.get(handle)?.twitterId)
}

function parseArticleUnsafe(
  article: HTMLElement,
  context?: ArticleParseContext,
): ArticleTargets | undefined {
  const statusLinks = [
    ...article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]'),
  ]
    .filter((link) => !inNestedArticle(link, article))
    .map((link) => parseStatusHref(link.getAttribute('href')))
    .filter((match): match is { handle: string; postId: string } =>
      Boolean(match),
    )

  const pageStatus = parseStatusPathname()
  const ownLink = ownPermalink(article)
  const openedArticle = !pageStatus
    ? undefined
    : context?.openedArticle !== undefined
      ? context.openedArticle
      : findOpenedArticle()
  const primaryArticle = Boolean(pageStatus && openedArticle === article)
  const selfLink =
    ownLink ??
    (primaryArticle
      ? statusLinks.find((link) => link.postId === pageStatus?.postId)
      : undefined)
  const statusMatch = selfLink ?? statusLinks[0]
  const semanticPostId = metaContent(article, 'meta[itemprop="identifier"]')

  const ad = primaryArticle ? undefined : parseAd(article, statusLinks)
  if (ad) return ad

  const postId =
    (isXNumericId(article.dataset.tweetId) && article.dataset.tweetId) ||
    (isXNumericId(semanticPostId) && semanticPostId) ||
    selfLink?.postId ||
    (primaryArticle ? pageStatus?.postId : undefined) ||
    statusMatch?.postId

  const authorScope =
    article.querySelector<HTMLElement>('[itemprop="author"]') ?? article
  const authorUrl = metaContent(authorScope, 'meta[itemprop="url"]')
  const authorUrlHandle = authorUrl
    ? (parseProfileHref(authorUrl) ??
      normalizeObservedHandle(
        new URL(authorUrl, location.origin).pathname
          .split('/')
          .filter(Boolean)[0] ?? '',
      ))
    : undefined
  const profileLinkHandle = collectProfileLinks(article, 4)
    .map((link) => parseProfileHref(link.getAttribute('href')))
    .find((candidate): candidate is string => Boolean(candidate))
  const handle = (
    primaryArticle
      ? [
          profileLinkHandle,
          authorUrlHandle,
          pageStatus?.handle,
          selfLink?.handle,
          statusMatch?.handle,
        ]
      : [
          selfLink?.handle,
          statusMatch?.handle,
          authorUrlHandle,
          profileLinkHandle,
        ]
  )
    .map((candidate) =>
      typeof candidate === 'string'
        ? normalizeObservedHandle(candidate)
        : undefined,
    )
    .find((candidate) => Boolean(candidate))
  const authorIdentifier = metaContent(
    authorScope,
    'meta[itemprop="identifier"]',
  )

  if (!postId || !handle) return undefined

  const normalizedHandle = handle
  const twitterId = selectTwitterId(
    postId,
    normalizedHandle,
    isXNumericId(authorIdentifier) ? authorIdentifier : undefined,
  )
  return targetsOf(postId, normalizedHandle, twitterId)
}

function targetsOf(
  postId: string | undefined,
  handle: string,
  twitterId: string | undefined,
): ArticleTargets {
  const profileUrl = canonicalTwitterProfileUrl({ handle, twitterId })
  const profileId = canonicalTwitterProfileId({ handle, twitterId })
  return {
    ...(postId
      ? {
          postTarget: {
            type: 'post' as const,
            id: postId,
            handle,
            twitterId,
            url: canonicalTwitterPostUrl(postId),
          },
        }
      : {}),
    profileTarget: {
      type: 'profile',
      id: profileId,
      handle,
      twitterId,
      url: profileUrl,
    },
  }
}

export function parseArticle(
  article: HTMLElement,
  context?: ArticleParseContext,
): ArticleTargets | undefined {
  try {
    return parseArticleUnsafe(article, context)
  } catch {
    return undefined
  }
}

export function isConnectPeoplePage(
  pathname = typeof location !== 'undefined' ? location.pathname : '',
): boolean {
  return /^\/i\/connect_people\/?$/i.test(pathname)
}

export function classifyPage(): string {
  const path = location.pathname
  if (/^\/[^/]+\/status\/\d+/.test(path)) return 'status'
  if (/^\/(home|explore|notifications|search)(\/|$)/.test(path)) {
    return 'timeline'
  }
  if (/^\/i\/(bookmarks|history|lists\/\d+)/.test(path)) return 'timeline'
  if (isConnectPeoplePage(path)) return 'connect'
  if (profileHandleFromPathname(path)) return 'profile'
  return 'other'
}

function lowestCommonAncestor(
  a: HTMLElement,
  b: HTMLElement,
  stop: HTMLElement,
): HTMLElement | undefined {
  const ancestors = new Set<HTMLElement>()
  let node: HTMLElement | null = a
  for (let depth = 0; depth < 8 && node && node !== stop; depth++) {
    ancestors.add(node)
    node = node.parentElement
  }
  node = b
  for (let depth = 0; depth < 8 && node && node !== stop; depth++) {
    if (ancestors.has(node)) return node
    node = node.parentElement
  }
  return undefined
}

/**
 * Author name row via profile-link clustering — independent of X class/testid
 * churn. Scoped to the article; only inspects a small prefix of profile links.
 */
function findAuthorNameRowByProfileLinks(
  article: HTMLElement,
): HTMLElement | undefined {
  const links = collectProfileLinks(article, 10)
  if (links.length === 0) return undefined

  let displayLink: HTMLAnchorElement | undefined
  let handleLink: HTMLAnchorElement | undefined
  for (const link of links) {
    const text = (link.textContent ?? '').trim()
    if (!text) continue
    if (text.startsWith('@')) {
      handleLink ??= link
    } else if (!displayLink) {
      displayLink = link
    }
    if (displayLink && handleLink) break
  }

  if (displayLink && handleLink) {
    const row = lowestCommonAncestor(displayLink, handleLink, article)
    if (row && row !== article) return row
  }

  const seed = displayLink ?? handleLink ?? links[0]
  if (!seed) return undefined
  // Prefer a compact parent (name + handle + badge), not the whole card.
  let node: HTMLElement | null = seed.parentElement
  for (let depth = 0; depth < 4 && node && node !== article; depth++) {
    const profileCount = collectProfileLinks(node, 4).length
    if (
      profileCount >= 1 &&
      node.querySelectorAll('a[href*="/status/"]').length === 0
    ) {
      return node
    }
    node = node.parentElement
  }
  return seed.parentElement ?? seed
}

/**
 * Row holding the author's display name and handle inside a tweet.
 * Prefer Schema.org / stable hooks, then testids, then profile-link heuristic.
 */
export function findAuthorNameRow(
  article: HTMLElement,
): HTMLElement | undefined {
  const bySchema = article.querySelector<HTMLElement>('[itemprop="author"]')
  if (bySchema) {
    const named = bySchema.querySelector<HTMLElement>('[itemprop="name"]')
    if (named) {
      const row =
        named.closest<HTMLElement>('div, span, h2') ?? named.parentElement
      if (row && article.contains(row)) return row
    }
    return bySchema
  }

  // Compatibility: X still exposes these today; keep as a fast path.
  const byTestId =
    article.querySelector<HTMLElement>('[data-testid="User-Name"]') ??
    article.querySelector<HTMLElement>('[data-testid="UserName"]')
  if (byTestId) return byTestId

  return findAuthorNameRowByProfileLinks(article)
}

/**
 * Profile-page name root (not inside a tweet article).
 * Semantic / heading hooks first; testids only as compatibility.
 */
export function findProfileNameRoot(
  doc: Document = document,
): HTMLElement | undefined {
  // Never the whole page: the left menu links to the reader's own profile.
  const main =
    doc.querySelector<HTMLElement>('main') ??
    doc.querySelector<HTMLElement>('[data-testid="primaryColumn"]')
  if (!main) return undefined

  const person = main.querySelector<HTMLElement>(
    '[itemtype="https://schema.org/Person"], [itemtype="http://schema.org/Person"]',
  )
  if (person) {
    const name =
      person.querySelector<HTMLElement>('[itemprop="name"]') ?? person
    return name.closest<HTMLElement>('div, h2, span') ?? name
  }

  const byTestId =
    main.querySelector<HTMLElement>('[data-testid="UserName"]') ??
    main.querySelector<HTMLElement>('[data-testid="User-Name"]')
  if (byTestId) return byTestId

  const pageHandle = profileHandleFromPathname(location.pathname)
  // X's newer layout: an <h1> with the name, and the @handle on the next line.
  let node = main.querySelector('h1')?.parentElement
  for (let depth = 0; depth < 3 && node && node !== main; depth++) {
    if (pageHandle && node.textContent?.toLowerCase().includes(`@${pageHandle}`)) {
      return node
    }
    node = node.parentElement
  }

  // A post or a user row can link to this profile too (affiliate badges do).
  const links = collectProfileLinks(main, 8).filter(
    (link) =>
      !link.closest('article, [data-testid="UserCell"], [role="link"][data-href]'),
  )
  const matched = pageHandle
    ? links.filter(
        (link) => parseProfileHref(link.getAttribute('href')) === pageHandle,
      )
    : links
  if (matched.length === 0) return undefined
  const display =
    matched.find((link) => {
      const text = (link.textContent ?? '').trim()
      return text && !text.startsWith('@')
    }) ?? matched[0]
  const handleLink =
    matched.find((link) => (link.textContent ?? '').trim().startsWith('@')) ??
    matched[1]
  if (display && handleLink) {
    return (
      lowestCommonAncestor(display, handleLink, main) ??
      display.parentElement ??
      display
    )
  }
  return display?.parentElement ?? display
}

/** Beside the name of a protected account. */
export const LOCK_SELECTOR = 'svg[data-testid="icon-lock"], use[href^="#icon-lock"]'

/** The icon name of the newer layout is the same in every language of X. */
const NAME_BADGE_SELECTOR = [
  'svg[data-testid="icon-verified"]',
  'svg:has(use[href*="icon-verified"])',
  'svg[aria-label*="Verified" i]',
  'svg[aria-label*="Affiliated" i]',
  'svg[aria-label*="Government" i]',
].join(', ')

/** Verified / affiliation badge near the author name, if present. */
export function findAuthorVerifiedBadge(
  root: HTMLElement,
): SVGElement | undefined {
  const scope = findAuthorNameRow(root) ?? root
  return scope.querySelector<SVGElement>(NAME_BADGE_SELECTOR) ?? undefined
}

/**
 * X's icon names are the same in every language. The row's role and labels are
 * not enough: a post with no replies, reposts, or likes has no role on it, and
 * a video player is a `role="group"` with labelled buttons too.
 */
const BOOKMARK_SELECTOR = [
  '[data-testid="bookmark"]',
  '[data-testid="removeBookmark"]',
  'use[href^="#icon-bookmark"]',
  'button[aria-label*="bookmark" i]',
  '[role="button"][aria-label*="bookmark" i]',
].join(', ')

const ENGAGEMENT_SELECTOR = [
  '[data-testid="reply"]',
  '[data-testid="retweet"]',
  '[data-testid="unretweet"]',
  '[data-testid="like"]',
  '[data-testid="unlike"]',
  'use[href^="#icon-reply"]',
  'use[href^="#icon-repost"]',
  'use[href^="#icon-heart"]',
  '[aria-label$="reply" i]',
  '[aria-label$="repost" i]',
  '[aria-label$="like" i]',
].join(', ')

function findOwnElement(
  article: HTMLElement,
  selector: string,
): Element | undefined {
  for (const el of article.querySelectorAll(selector)) {
    if (!inNestedArticle(el, article)) return el
  }
  return undefined
}

/**
 * The reply / repost / like / bookmark row of a post: the closest element
 * around Bookmark that also holds one of the others.
 */
export function findPostActionBar(
  article: HTMLElement,
  bookmark = findBookmarkControl(article),
): HTMLElement | undefined {
  const start = bookmark ?? findOwnElement(article, ENGAGEMENT_SELECTOR)
  let bar = start?.parentElement
  while (bar && bar !== article) {
    const engagement = bar.querySelectorAll(ENGAGEMENT_SELECTOR)
    // Without Bookmark the start itself is one, so the row needs a second.
    if (bookmark ? engagement.length > 0 : hasOtherControl(engagement, start!)) {
      return bar
    }
    bar = bar.parentElement
  }
  return undefined
}

function hasOtherControl(found: Iterable<Element>, start: Element): boolean {
  const own = start.closest('button, a, [role="button"]') ?? start
  for (const el of found) if (!own.contains(el)) return true
  return false
}

/**
 * Compact score + chip mount for **UserAuthor** (tweet articles only).
 * Home User-Name is a row — last child after name/handle/time. Status
 * User-Name is a column — last child of the first inner name row.
 * Not UserRail / UserRow / UserHero — those use `placeAfterDisplayNameIcons`.
 */
export const AUTHOR_META_ATTR = 'data-attentionx-author-meta'

const AUTHOR_META_MOUNT_STYLE = [
  'display:inline-flex',
  'align-items:center',
  'align-self:center',
  'flex:0 0 auto',
  'flex-wrap:nowrap',
  'max-height:16px',
  'line-height:16px',
  'vertical-align:middle',
  'margin:0',
  'padding:0',
  'position:relative',
  'z-index:8',
].join(';')

function isAttentionxHost(el: Element): boolean {
  for (const name of el.getAttributeNames()) {
    if (name.startsWith('data-attentionx-')) return true
  }
  return false
}

function isNameLineIcon(el: Element): boolean {
  if (isAttentionxHost(el)) return false
  if (el instanceof HTMLAnchorElement) return false
  const svg =
    el instanceof SVGElement && el.tagName.toLowerCase() === 'svg'
      ? el
      : el.querySelector('svg')
  return svg?.matches(NAME_BADGE_SELECTOR) ?? false
}

/** Display-name profile link (not @handle, not a status permalink). */
export function findDisplayNameProfileLink(
  scope: HTMLElement,
): HTMLAnchorElement | undefined {
  for (const link of scope.querySelectorAll<HTMLAnchorElement>(
    'a[href^="/"], a[href*="://"]',
  )) {
    const href = link.getAttribute('href') ?? ''
    if (/\/status\//i.test(href)) continue
    const text = (link.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text || text.startsWith('@') || text.length > 80) continue
    return link
  }
  return undefined
}

/**
 * Flex cluster inside the display-name link (name text + verified icons).
 * UserHero / UserRow / UserRail append here. Not used for timeline UserAuthor.
 *
 * Profile UserName often has no wrapping `<a>` (already on that profile).
 * Fall back to the handle-free name line so chrome is not dumped as a
 * stretched sibling of the whole name+handle column — that miss-hit is
 * what made score/chip need a second click.
 */
export function findDisplayNameIconCluster(
  scope: HTMLElement,
): HTMLElement | undefined {
  const link = findDisplayNameProfileLink(scope)
  if (link && scope.contains(link)) {
    const cluster = link.firstElementChild
    if (
      cluster instanceof HTMLElement &&
      cluster !== link &&
      (cluster.querySelector('span') || cluster.querySelector('svg'))
    ) {
      return cluster
    }
  }
  return findUnlinkedDisplayNameCluster(scope)
}

function clusterContainsHandle(el: HTMLElement): boolean {
  for (const span of el.querySelectorAll('span')) {
    if (isAttentionxHost(span)) continue
    if (
      span.closest(
        '[data-attentionx-score], [data-attentionx-chip], [data-attentionx-connect-meta], [data-attentionx-profile-score], [data-attentionx-profile-chip]',
      )
    ) {
      continue
    }
    const text = (span.textContent ?? '').trim()
    if (text.startsWith('@') && text.length > 1 && !span.querySelector('span')) {
      return true
    }
  }
  return false
}

function findUnlinkedDisplayNameLeaf(
  scope: HTMLElement,
): HTMLElement | undefined {
  for (const span of scope.querySelectorAll<HTMLElement>('span')) {
    if (isAttentionxHost(span)) continue
    if (
      span.closest(
        '[data-attentionx-score], [data-attentionx-chip], [data-attentionx-connect-meta], [data-attentionx-profile-score], [data-attentionx-profile-chip]',
      )
    ) {
      continue
    }
    const text = (span.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text || text.startsWith('@') || text.length > 80) continue
    if (span.querySelector('span')) continue
    return span
  }
  return undefined
}

function findUnlinkedDisplayNameCluster(
  scope: HTMLElement,
): HTMLElement | undefined {
  // The profile header of X's newer layout: the name is the <h1> of its line.
  const heading = scope.querySelector('h1')?.parentElement
  if (heading && heading !== scope) return heading

  const badge = scope.querySelector<SVGElement>(NAME_BADGE_SELECTOR)
  const start: Element | undefined = badge ?? findUnlinkedDisplayNameLeaf(scope)
  if (!start) return undefined

  const candidates: HTMLElement[] = []
  let node: HTMLElement | null =
    start instanceof HTMLElement ? start : start.parentElement
  while (node && node !== scope && scope.contains(node)) {
    const tag = node.tagName
    if (
      tag !== 'BUTTON' &&
      tag !== 'SVG' &&
      !isAttentionxHost(node) &&
      !clusterContainsHandle(node)
    ) {
      candidates.push(node)
    }
    node = node.parentElement
  }
  if (candidates.length === 0) return undefined

  const branched = candidates.find((el) => {
    let n = 0
    for (const child of el.children) {
      if (!isAttentionxHost(child)) n += 1
      if (n >= 2) return true
    }
    return false
  })
  if (branched) return branched

  for (let i = candidates.length - 1; i >= 0; i--) {
    const el = candidates[i]
    if (!el) continue
    const inline = el.style.flexDirection.trim()
    if (inline === 'row' || inline === 'row-reverse') return el
    const dir = flexDirectionOf(el)
    if (dir === 'row' || dir === 'row-reverse') return el
  }
  return candidates[candidates.length - 1]
}

/**
 * UserHero / UserRow / UserRail only: last on the display-name line after
 * verified/affiliation icons. Do not use for tweet UserAuthor — X puts
 * @handle / time (and often Grok/more) on that row; those chromes use
 * `ensureAuthorNameMetaMount` instead.
 */
export function placeAfterDisplayNameIcons(
  scope: HTMLElement,
  host: HTMLElement,
): void {
  // Moving a node that is already in place is still a DOM change, and every
  // DOM change starts another pass. Callers run this on each pass.
  if (
    host.parentElement !== scope &&
    scope.contains(host) &&
    onlyOursAfter(host)
  ) {
    return
  }
  const cluster = findDisplayNameIconCluster(scope)
  if (cluster) {
    if (host.parentElement !== cluster || !onlyOursAfter(host)) {
      cluster.append(host)
    }
    return
  }
  const link = findDisplayNameProfileLink(scope)
  if (link && scope.contains(link)) {
    let last: Element = link
    let settled = false
    let next = link.nextElementSibling
    while (next && (isAttentionxHost(next) || isNameLineIcon(next))) {
      if (next === host) settled = true
      else {
        last = next
        if (!isAttentionxHost(next)) settled = false
      }
      next = next.nextElementSibling
    }
    if (settled) return
    last.insertAdjacentElement('afterend', host)
    return
  }
  if (host.parentElement !== scope || !onlyOursAfter(host)) scope.append(host)
}

/** No X element follows `host` in its parent. */
function onlyOursAfter(host: Element): boolean {
  let next = host.nextElementSibling
  while (next && isAttentionxHost(next)) next = next.nextElementSibling
  return next === null
}

// X never changes a name row's direction after mount; recycled rows are
// fresh elements. getComputedStyle forces style recalc, so read it once.
const flexDirectionCache = new WeakMap<HTMLElement, string>()

function flexDirectionOf(el: HTMLElement): string {
  const cached = flexDirectionCache.get(el)
  if (cached !== undefined) return cached
  const inline = el.style.flexDirection.trim()
  const value = inline || getComputedStyle(el).flexDirection
  flexDirectionCache.set(el, value)
  return value
}

function firstNonMetaChild(nameRow: HTMLElement): HTMLElement | undefined {
  for (const child of nameRow.children) {
    if (child instanceof HTMLElement && !child.hasAttribute(AUTHOR_META_ATTR)) {
      return child
    }
  }
  return undefined
}

/**
 * UserAuthor parent: Home `User-Name` is a row (append last after handle/time).
 * Status `User-Name` is a column — first inner row only. Do not share this
 * with UserRail / UserRow / UserHero.
 */
function authorMetaParent(nameRow: HTMLElement): HTMLElement {
  const direction = flexDirectionOf(nameRow)
  if (direction !== 'column' && direction !== 'column-reverse') return nameRow
  return firstNonMetaChild(nameRow) ?? nameRow
}

const USER_CARD_TRIGGER_SELECTOR = '[data-anchor-to-hovered-child]'

function createAuthorMetaMount(): HTMLElement {
  const mount = document.createElement('div')
  mount.setAttribute(AUTHOR_META_ATTR, 'true')
  mount.style.cssText = AUTHOR_META_MOUNT_STYLE
  return mount
}

export function ensureAuthorNameMetaMount(
  article: HTMLElement,
): HTMLElement | undefined {
  const nameRow = findAuthorNameRow(article)
  if (!nameRow) return undefined

  // X's newer layout wraps avatar and names in the area that opens its user
  // card. Sit right after it, so our score does not open that card.
  const hoverArea = nameRow.closest<HTMLElement>(USER_CARD_TRIGGER_SELECTOR)
  if (hoverArea && article.contains(hoverArea)) {
    const next = hoverArea.nextElementSibling
    if (next instanceof HTMLElement && next.hasAttribute(AUTHOR_META_ATTR)) {
      return next
    }
    const mount =
      hoverArea.parentElement?.querySelector<HTMLElement>(
        `:scope > [${AUTHOR_META_ATTR}]`,
      ) ?? createAuthorMetaMount()
    mount.style.marginInlineStart = '4px'
    hoverArea.after(mount)
    // An opened post has only the menu on this line, at the far end.
    const rest = mount.nextElementSibling
    mount.style.marginInlineEnd =
      !rest || rest.querySelector('button') ? 'auto' : ''
    return mount
  }

  const parent = authorMetaParent(nameRow)
  const existing = nameRow.querySelector<HTMLElement>(`[${AUTHOR_META_ATTR}]`)
  if (existing) {
    if (parent.lastElementChild !== existing) {
      parent.append(existing)
    }
    return existing
  }

  const mount = createAuthorMetaMount()
  parent.append(mount)
  return mount
}

const AVATAR_ANCHOR_SELECTOR = [
  '[data-testid^="UserAvatar"]',
  '[data-testid="Tweet-User-Avatar"]',
  '[data-testid="UserAvatar-Container"]',
].join(', ')

/**
 * Fixed-size avatar container for an absolute author-chip overlay.
 * Prefer testids; fall back to the first profile-link image wrapper.
 */
export function findAuthorAvatarAnchor(
  article: HTMLElement,
): HTMLElement | undefined {
  const byTestId = article.querySelector<HTMLElement>(AVATAR_ANCHOR_SELECTOR)
  if (byTestId) return byTestId

  for (const link of collectProfileLinks(article, 4)) {
    const img = link.querySelector('img')
    if (!img) continue
    const wrap =
      img.closest<HTMLElement>('div, span, a') ?? link
    if (wrap !== article) return wrap
  }
  return undefined
}

/** Bookmark / remove-bookmark control in the post action bar. */
export function findBookmarkControl(
  article: HTMLElement,
): HTMLElement | undefined {
  const found = findOwnElement(article, BOOKMARK_SELECTOR)
  if (!found) return undefined
  if (found instanceof HTMLElement) return found
  return found.closest<HTMLElement>('button, [role="button"]') ?? undefined
}

const starNudge = new WeakSet<HTMLElement>()

/** True when the star's next sibling is the bookmark slot. Reads no layout. */
export function actionStarBeforeBookmark(host: HTMLElement): boolean {
  const next = host.nextElementSibling
  return Boolean(
    next &&
      (next.matches(BOOKMARK_SELECTOR) || next.querySelector(BOOKMARK_SELECTOR)),
  )
}

/**
 * Post star as an action-bar icon immediately before Bookmark.
 * Already in that slot is a no-op — no layout read. One follow-up frame
 * catches X moving the node during the same commit; it does not repeat.
 */
export function placePostActionStar(
  article: HTMLElement,
  host: HTMLElement,
  followUp = true,
): boolean {
  const bookmark = findBookmarkControl(article)
  const bar = findPostActionBar(article, bookmark)
  if (!bar) return false
  let before: ChildNode | null = null
  if (bookmark && bar.contains(bookmark)) {
    let slot: HTMLElement = bookmark
    while (slot.parentElement && slot.parentElement !== bar) {
      slot = slot.parentElement
    }
    before = slot
  }
  if (host.parentElement === bar && host.nextSibling === before) return true
  bar.insertBefore(host, before)
  if (followUp && !starNudge.has(host)) {
    starNudge.add(host)
    requestAnimationFrame(() => {
      starNudge.delete(host)
      if (!host.isConnected) return
      placePostActionStar(article, host, false)
    })
  }
  return true
}

export type ArticleScanHandler = (
  article: HTMLElement,
  targets: ArticleTargets,
) => void

export type ArticleVisibilityHandler = (
  article: HTMLElement,
  targets: ArticleTargets,
  visible: boolean,
) => void

export type ArticleRemovalHandler = (article: HTMLElement) => void

export type ArticleScanBatchHandler = () => void

/**
 * Finds tweet articles across SPA navigation and reports which of them are
 * near the viewport, so trust lookups follow what the operator can actually see.
 */
export class ArticleScanner {
  #mutationObserver?: MutationObserver
  #intersectionObserver?: IntersectionObserver
  #scanTimer: ReturnType<typeof setTimeout> | undefined
  #catchUpTimer: ReturnType<typeof setTimeout> | undefined
  #enabled = false
  #needsFullScan = true
  readonly #onScan: ArticleScanHandler
  readonly #onVisibility: ArticleVisibilityHandler
  readonly #onRemoved?: ArticleRemovalHandler
  readonly #onPageChange?: (page: string) => void
  readonly #onScanBatchEnd?: ArticleScanBatchHandler
  readonly #targets = new WeakMap<HTMLElement, ArticleTargets>()
  #observed = new Set<HTMLElement>()
  #lastPage = ''

  constructor(options: {
    onScan: ArticleScanHandler
    onVisibility: ArticleVisibilityHandler
    onRemoved?: ArticleRemovalHandler
    onPageChange?: (page: string) => void
    /** Called once after each scan pass (not per article). */
    onScanBatchEnd?: ArticleScanBatchHandler
  }) {
    this.#onScan = options.onScan
    this.#onVisibility = options.onVisibility
    this.#onRemoved = options.onRemoved
    this.#onPageChange = options.onPageChange
    this.#onScanBatchEnd = options.onScanBatchEnd
  }

  get enabled(): boolean {
    return this.#enabled
  }

  start(root: HTMLElement = document.documentElement): void {
    if (this.#enabled) return
    this.#enabled = true
    this.#needsFullScan = true
    this.#mutationObserver = new MutationObserver((mutations) => {
      let relevant = this.#needsFullScan
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          relevant = true
          continue
        }
        if (mutation.type !== 'childList') continue
        // Also schedule on removals so recycled cells detach cleanly.
        if (
          mutation.addedNodes.length > 0 ||
          mutation.removedNodes.length > 0
        ) {
          relevant = true
        }
      }
      if (relevant) this.schedule()
    })
    this.#mutationObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-testid', 'data-tweet-id'],
    })
    this.#intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const article = entry.target as HTMLElement
          const targets = this.#targets.get(article) ?? parseArticle(article)
          if (!targets) continue
          this.#targets.set(article, targets)
          this.#onVisibility(article, targets, entry.isIntersecting)
        }
      },
      { root: null, rootMargin: '200px 0px', threshold: 0 },
    )
    window.addEventListener('popstate', this.#onPopState)
    this.scan()
  }

  stop(): void {
    this.#enabled = false
    if (this.#scanTimer !== undefined) clearTimeout(this.#scanTimer)
    this.#scanTimer = undefined
    if (this.#catchUpTimer !== undefined) clearTimeout(this.#catchUpTimer)
    this.#catchUpTimer = undefined
    this.#mutationObserver?.disconnect()
    this.#mutationObserver = undefined
    this.#intersectionObserver?.disconnect()
    this.#intersectionObserver = undefined
    this.#observed.clear()
    this.#needsFullScan = true
    window.removeEventListener('popstate', this.#onPopState)
  }

  schedule(): void {
    if (!this.#enabled) return
    // Do not reset an in-flight timer — X profile/timeline testid churn
    // would otherwise starve the pass (same as UserCell).
    if (this.#scanTimer !== undefined) return
    this.#scanTimer = setTimeout(() => {
      this.#scanTimer = undefined
      this.#runScan()
    }, 180)
  }

  #armCatchUp(): void {
    if (this.#catchUpTimer !== undefined) return
    this.#catchUpTimer = setTimeout(() => {
      this.#catchUpTimer = undefined
      if (this.#enabled) this.#runScan()
    }, 600)
  }

  /** Force a full document article pass (SPA navigation / feature reapply). */
  requestFullScan(): void {
    this.#needsFullScan = true
    this.schedule()
    this.#armCatchUp()
  }

  /** Immediate full document pass. */
  scan(): void {
    this.#needsFullScan = true
    if (this.#scanTimer !== undefined) {
      clearTimeout(this.#scanTimer)
      this.#scanTimer = undefined
    }
    this.#runScan()
    this.#armCatchUp()
  }

  #runScan(): void {
    if (!this.#enabled) return
    const page = classifyPage()
    document.documentElement.dataset.attentionxPage = page
    if (page !== this.#lastPage) {
      this.#lastPage = page
      this.#onPageChange?.(page)
    }

    // Always walk current articles. Mutations only schedule this pass; skipping
    // onScan for "unchanged" targets left chips unmounted after feature apply
    // raced ahead of the first tweet paint.
    this.#needsFullScan = false

    // Hoist the lookup of the opened post: one document query per
    // pass instead of one per article.
    const parseContext: ArticleParseContext = {
      openedArticle: findOpenedArticle() ?? null,
    }

    const seen = new Set<HTMLElement>()
    for (const article of document.querySelectorAll<HTMLElement>(
      ARTICLE_SELECTOR,
    )) {
      if (!article.isConnected) continue
      const parsed = parseArticle(article, parseContext)
      if (!parsed) continue
      seen.add(article)
      this.#targets.set(article, parsed)
      if (!this.#observed.has(article)) {
        this.#observed.add(article)
        this.#intersectionObserver?.observe(article)
      }
      try {
        this.#onScan(article, parsed)
      } catch {
        // One tweet must not skip the rest of the pass.
      }
    }

    for (const article of this.#observed) {
      if (seen.has(article) && article.isConnected) continue
      this.#observed.delete(article)
      this.#intersectionObserver?.unobserve(article)
      this.#onRemoved?.(article)
    }

    this.#onScanBatchEnd?.()
  }

  #onPopState = (): void => {
    this.requestFullScan()
  }
}
