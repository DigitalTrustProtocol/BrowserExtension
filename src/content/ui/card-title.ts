import { sanitizeXPostDetails, type XPostDetails } from '../../shared/x-post-details'
import {
  findAuthorNameRow,
  findPostActionBar,
  LOCK_SELECTOR,
  parseStatusHref,
} from '../scanner'

/** Soft cap for trust-card titles so the popup layout stays compact. */
export const CARD_TITLE_MAX_CHARS = 40

/** Collapse whitespace and ellipsize at a word boundary when possible. */
export function capCardTitle(
  text: string,
  maxChars = CARD_TITLE_MAX_CHARS,
): string {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (!collapsed) return ''
  if (collapsed.length <= maxChars) return collapsed
  const slice = collapsed.slice(0, Math.max(1, maxChars - 1))
  const space = slice.lastIndexOf(' ')
  const base =
    space > Math.floor(maxChars * 0.45) ? slice.slice(0, space) : slice
  return `${base}…`
}

function firstWords(text: string, maxWords: number): string {
  return text.split(/\s+/).filter(Boolean).slice(0, maxWords).join(' ')
}

function isAvatarImage(img: Element): boolean {
  return Boolean(
    img.closest(
      '[data-testid^="UserAvatar"], [data-testid="Tweet-User-Avatar"], [data-testid="UserAvatar-Container"]',
    ),
  )
}

/**
 * Headline for a post trust popup: first words of body text, else media
 * alt/name, else a short prefix of the post id.
 */
export function readPostHeadline(
  article: HTMLElement,
  postId?: string,
): string {
  const body = readPostText(article).replace(/\s+/g, ' ').trim()
  if (body) return capCardTitle(firstWords(body, 8))

  for (const img of article.querySelectorAll<HTMLImageElement>('img[alt]')) {
    if (isAvatarImage(img)) continue
    const alt = (img.getAttribute('alt') ?? '').trim()
    if (!alt || /^image$/i.test(alt)) continue
    return capCardTitle(alt)
  }

  for (const el of article.querySelectorAll<HTMLElement>(
    '[data-testid="videoPlayer"], [data-testid="videoComponent"], video',
  )) {
    const label = (
      el.getAttribute('aria-label') ??
      el.getAttribute('title') ??
      ''
    ).trim()
    if (label) return capCardTitle(label)
  }

  for (const el of article.querySelectorAll<HTMLElement>(
    '[data-testid="tweetPhoto"], [data-testid="card.wrapper"]',
  )) {
    const label = (
      el.getAttribute('aria-label') ??
      el.getAttribute('title') ??
      ''
    ).trim()
    if (label) return capCardTitle(label)
  }

  const id = (postId ?? '').trim()
  if (id) return capCardTitle(id, 14)

  return ''
}

/** Not a part of a post that is quoted: that is one link, or has a face and a time of its own. */
function isOwn(article: HTMLElement, element: Element): boolean {
  if (element.closest('article') !== article) return false
  const names = findAuthorNameRow(article)
  let around = element.parentElement
  while (around && around !== article && !(names && around.contains(names))) {
    if (around.matches('[role="link"]:not(a), [data-href*="/status/"]')) return false
    // The face stands before the words it belongs to.
    const face = around.querySelector('img[src*="/profile_images/"]')
    if (
      face &&
      around.querySelector('time') &&
      face.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING
    ) {
      return false
    }
    around = around.parentElement
  }
  return true
}

/**
 * The words of a post. The older page of X labels them. The newer one has only a text
 * element (`dir="auto"`) after the line with the names, and one more for each paragraph.
 */
export function readPostText(article: HTMLElement): string {
  const labelled = [...article.querySelectorAll('[data-testid="tweetText"]')].find((element) =>
    isOwn(article, element),
  )
  if (labelled) return textWithEmoji(labelled)
  const names = findAuthorNameRow(article)
  const actions = findPostActionBar(article)
  const texts = [...article.querySelectorAll('[dir="auto"]')].filter(
    (element) =>
      isOwn(article, element) &&
      !names?.contains(element) &&
      !element.contains(names ?? null) &&
      !actions?.contains(element) &&
      !element.closest('a, button, h1, h2, time') &&
      !element.parentElement?.closest('[dir="auto"]') &&
      Boolean(element.textContent?.trim()),
  )
  const place = texts[0]?.parentElement
  return texts
    .filter((element) => element.parentElement === place)
    .map(textWithEmoji)
    .join('\n')
}

/** X draws emoji as pictures. `textContent` alone would lose them, and line breaks. */
function textWithEmoji(element: Element): string {
  let text = ''
  for (const node of element.childNodes) {
    if (node instanceof HTMLImageElement) text += node.alt
    else if (node instanceof HTMLBRElement) text += '\n'
    else if (node instanceof Element) text += textWithEmoji(node)
    else if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? ''
  }
  return text
}

/** The card of a quoted post. The newer page has a link to it, the older one only its look. */
function readQuotedPost(article: HTMLElement): unknown {
  const card = [
    ...article.querySelectorAll<HTMLElement>('[role="link"]:not(a), [data-href*="/status/"]'),
  ].find((element) => element.closest('article') === article)
  if (!card || card.querySelector(LOCK_SELECTOR)) return undefined
  const link =
    parseStatusHref(card.dataset.href) ??
    parseStatusHref(card.querySelector('a[href*="/status/"]')?.getAttribute('href'))
  const words = [...card.querySelectorAll('[data-testid="tweetText"], [dir="auto"]')].filter(
    (element) => !element.closest('a, time') && !element.parentElement?.closest('[dir="auto"]'),
  )
  const handle = [...card.querySelectorAll('span')]
    .map((element) => element.textContent?.trim() ?? '')
    .find((text) => /^@\w{1,15}$/.test(text))
  return {
    postId: link?.postId,
    authorHandle: link?.handle ?? handle,
    text: words.map(textWithEmoji).join('\n'),
    media: [...card.querySelectorAll<HTMLImageElement>('img[src^="https://pbs.twimg.com/media/"]')].map(
      (image) => ({ kind: 'photo', url: image.src }),
    ),
  }
}

/** Text and pictures as the page shows them, for what X's answer did not say. */
export function readPostDetails(article: HTMLElement): XPostDetails | undefined {
  const own = <T extends Element>(selector: string): T[] =>
    [...article.querySelectorAll<T>(selector)].filter((element) => isOwn(article, element))
  return sanitizeXPostDetails({
    text: readPostText(article),
    quoted: readQuotedPost(article),
    media: [
      ...own<HTMLImageElement>('img[src^="https://pbs.twimg.com/media/"]').map((image) => ({
        kind: 'photo',
        url: image.src,
      })),
      ...own<HTMLVideoElement>('video[poster]').map((video) => ({
        kind: 'video',
        url: video.poster,
      })),
    ],
  })
}
