import { isDemoMode, onAppModeChange } from '../app-mode'
import { t } from '../i18n'
import { findAuthorNameRow, findProfileNameRoot } from '../scanner'
import type { TrustSummary } from '../trust-summary'
import type { TrustTone } from '../types'
import {
  formatTrustScore as formatTrustScoreShared,
  TONE_COLORS,
  type FormatTrustScoreParts,
} from '../../shared/trust-score-format'
import { X_FONT } from './icons'

export const SIGNAL_STYLE_ID = 'attentionx-signals'

export { TONE_COLORS }

export type TonePattern = 'solid' | 'dashed' | 'dotted'

/**
 * One line for each answer, told apart by its pattern as well as its color, as many people
 * see red and green alike. Never two lines: X cuts a name off below its own line of text.
 */
export function patternForTone(
  tone: keyof typeof TONE_COLORS,
): TonePattern {
  switch (tone) {
    case 'trust':
      return 'solid'
    case 'question':
      return 'dashed'
    case 'misleading':
      return 'dotted'
    default: {
      const _exhaustive: never = tone
      return _exhaustive
    }
  }
}

/**
 * Underline the display-name leaf only (span>span), never the @handle
 * (single span) and never UserRail/UserRow chrome. Degree/chip mounts are
 * `span > span` inside the name `<a>`, so they would match the leaf without
 * the exclusions. Driven by tone on article/profile root — do not stamp
 * attributes onto React-managed name nodes (X strips them → flicker).
 * Pattern (solid / dashed / dotted) is the colorblind channel; color stays.
 */
function displayNameRule(tone: keyof typeof TONE_COLORS): string {
  const axHost =
    ':not([data-attentionx-score]):not([data-attentionx-connect-meta]):not([data-attentionx-chip])'
  const leaf =
    `a[href^="/"]:not([href*="/status/"]) span > span:not(:has(span))${axHost}`
  // X's newer layout has no test ids: the name is a `<div dir="auto">` in the
  // profile link, and the profile header is an `<h1>`.
  const newLayoutName =
    'a[href^="/"]:not([href*="/status/"]) > div[dir="auto"]'
  // On a profile the name is no link, and the tone is on `UserName` itself.
  const profileLeaf = `span > span:not(:has(span, svg)):not([data-testid="userFollowIndicator"] *)${axHost}`
  const style = patternForTone(tone)
  return `
[data-attentionx-author-tone="${tone}"] [data-testid="User-Name"] ${leaf},
[data-attentionx-author-tone="${tone}"] [data-testid="UserName"] ${leaf},
[data-attentionx-profile-tone="${tone}"] [data-testid="User-Name"] ${leaf},
[data-attentionx-profile-tone="${tone}"] [data-testid="UserName"] ${leaf},
[data-testid="UserName"][data-attentionx-profile-tone="${tone}"] ${profileLeaf},
[data-attentionx-connect-tone="${tone}"] ${leaf},
[data-attentionx-connect-tone="${tone}"] > a[href^="/"]:not([href*="/status/"]):first-of-type:not(:has(span)),
[data-attentionx-author-tone="${tone}"] ${newLayoutName},
[data-attentionx-connect-tone="${tone}"] ${newLayoutName},
[data-attentionx-profile-tone="${tone}"] h1 {
  text-decoration: underline;
  text-decoration-style: ${style};
  text-decoration-color: ${TONE_COLORS[tone]};
  text-underline-offset: 3px;
  text-decoration-thickness: 2px;
}`
}

const STYLE_TEXT =
  (['trust', 'question', 'misleading'] as const)
    .map((tone) => displayNameRule(tone))
    .join('\n') +
  `
[data-attentionx-score],
[data-attentionx-connect-meta],
[data-attentionx-author-meta],
[data-attentionx-profile-score] {
  text-decoration: none !important;
}
/* X draws a "·" before each item of its name row. Ours is not one of them. */
[data-attentionx-author-meta]::before {
  content: none !important;
}`

/**
 * In Demo each mark next to a name has a "DEMO" tag, on posts, in lists, and on profiles.
 * The trust is made up, but the accounts are real, and a picture of the page can be cut
 * out and passed on: the tag goes along. It stands behind the button, or behind the pill
 * where there is no button.
 * A function, because `icons` needs this module and is not ready before it.
 */
const demoStyleText = (): string => `
[data-attentionx-author-meta]:has([data-attentionx-chip], [data-attentionx-score]:not(.hidden))::after,
[data-attentionx-connect-meta]:has([data-attentionx-chip], [data-attentionx-score]:not(.hidden))::after,
[data-attentionx-profile-chip]::after,
[data-attentionx-profile-score]:has([data-attentionx-score]:not(.hidden)):not(:has(~ [data-attentionx-profile-chip]))::after {
  content: 'DEMO' !important;
  display: inline-block;
  flex: 0 0 auto;
  box-sizing: border-box;
  height: 14px;
  margin: 0 0 0 3px;
  padding: 0 4px;
  border-radius: 4px;
  background: #0a66b7;
  color: #fff;
  font: 700 9px/14px ${X_FONT};
  letter-spacing: .06em;
  vertical-align: middle;
}`

const signalStyleText = (): string =>
  isDemoMode() ? STYLE_TEXT + demoStyleText() : STYLE_TEXT

let stopFollowingMode: (() => void) | undefined

export function ensureSignalStylesheet(): void {
  if (document.getElementById(SIGNAL_STYLE_ID)) return
  const style = document.createElement('style')
  style.id = SIGNAL_STYLE_ID
  style.textContent = signalStyleText()
  ;(document.head ?? document.documentElement).append(style)
  stopFollowingMode ??= onAppModeChange(() => {
    const current = document.getElementById(SIGNAL_STYLE_ID)
    if (current) current.textContent = signalStyleText()
  })
}

export function removeSignalStylesheet(): void {
  stopFollowingMode?.()
  stopFollowingMode = undefined
  document.getElementById(SIGNAL_STYLE_ID)?.remove()
}

/**
 * Resolve the author/profile name container without depending on one X markup
 * shape. Accepts an article, a name row, or a profile header root.
 */
function resolveNameScope(scope: ParentNode): HTMLElement {
  if (scope instanceof HTMLElement) {
    // Prefer the tweet name row even when scope is the article — status pages
    // have empty avatar profile links before User-Name in document order.
    const nestedName =
      scope.querySelector<HTMLElement>('[data-testid="User-Name"]') ??
      scope.querySelector<HTMLElement>('[data-testid="UserName"]')
    if (nestedName) return nestedName

    if (
      scope.dataset.testid === 'User-Name' ||
      scope.dataset.testid === 'UserName' ||
      scope.getAttribute('itemprop') === 'author' ||
      scope.getAttribute('itemprop') === 'name'
    ) {
      return scope
    }
    const inArticle = findAuthorNameRow(scope)
    if (inArticle) return inArticle
    if (scope === document.documentElement || scope === document.body) {
      return findProfileNameRoot() ?? scope
    }
    return scope
  }
  return findProfileNameRoot() ?? (document.body as HTMLElement)
}

function isHandleText(text: string): boolean {
  return text.startsWith('@')
}

function isUsableDisplayText(text: string): boolean {
  return Boolean(text) && !isHandleText(text) && text.length <= 80
}

/**
 * The DOM node that renders the visible display name (not the @handle).
 * Prefers an innermost leaf span so underline paints on X's nested name text.
 */
export function findDisplayNameElement(
  scope: ParentNode,
): HTMLElement | undefined {
  const row = resolveNameScope(scope)

  for (const link of row.querySelectorAll<HTMLAnchorElement>(
    'a[href^="/"], a[href*="://"]',
  )) {
    const href = link.getAttribute('href') ?? ''
    if (/\/status\//i.test(href)) continue
    const text = (link.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!isUsableDisplayText(text)) continue

    // Prefer the leaf text span inside the link (status pages nest deeply).
    for (const span of link.querySelectorAll<HTMLElement>('span')) {
      const spanText = (span.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (spanText !== text) continue
      if (span.querySelector('span')) continue
      return span
    }
    return link
  }

  for (const span of row.querySelectorAll<HTMLElement>('span')) {
    const text = (span.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!isUsableDisplayText(text)) continue
    if (span.querySelector('span')) continue
    // Skip our own mounts.
    if (
      span.closest(
        '[data-attentionx-chip], [data-attentionx-score], [data-attentionx-author-meta], [data-attentionx-connect-meta]',
      )
    ) {
      continue
    }
    return span
  }

  return undefined
}

/**
 * Reads the visible display name from the author/profile name area.
 * Used by the author trust popup title.
 */
export function readDisplayName(scope: ParentNode): string | undefined {
  const el = findDisplayNameElement(scope)
  return el ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : undefined
}

export function setAuthorTone(
  article: HTMLElement,
  tone: TrustTone | undefined,
): void {
  if (!tone || tone === 'neutral') {
    if (article.dataset.attentionxAuthorTone !== undefined) {
      delete article.dataset.attentionxAuthorTone
    }
    return
  }
  if (article.dataset.attentionxAuthorTone === tone) return
  ensureSignalStylesheet()
  article.dataset.attentionxAuthorTone = tone
}

export function setPostTone(
  article: HTMLElement,
  tone: TrustTone | undefined,
): void {
  if (!tone || tone === 'neutral') {
    if (article.dataset.attentionxPostTone !== undefined) {
      delete article.dataset.attentionxPostTone
    }
    return
  }
  if (article.dataset.attentionxPostTone === tone) return
  ensureSignalStylesheet()
  article.dataset.attentionxPostTone = tone
}

export function setProfileTone(
  root: HTMLElement,
  tone: TrustTone | undefined,
): void {
  if (!tone || tone === 'neutral') {
    if (root.dataset.attentionxProfileTone !== undefined) {
      delete root.dataset.attentionxProfileTone
    }
    return
  }
  if (root.dataset.attentionxProfileTone === tone) return
  ensureSignalStylesheet()
  root.dataset.attentionxProfileTone = tone
}

/**
 * UserCell name column: underline the display-name leaf only (not @handle).
 * Tone is stamped on this column — selectors must not require a nested
 * `[data-attentionx-connect-tone]` descendant (that never matches).
 */
export function setConnectPeopleTone(
  nameColumn: HTMLElement,
  tone: TrustTone | undefined,
): void {
  if (!tone || tone === 'neutral') {
    if (nameColumn.dataset.attentionxConnectTone !== undefined) {
      delete nameColumn.dataset.attentionxConnectTone
    }
    return
  }
  if (nameColumn.dataset.attentionxConnectTone === tone) return
  ensureSignalStylesheet()
  nameColumn.dataset.attentionxConnectTone = tone
}

export function clearArticleSignals(article: HTMLElement): void {
  delete article.dataset.attentionxAuthorTone
  delete article.dataset.attentionxPostTone
}

/** Reverts every host-page mutation this module can make. */
export function clearAllSignals(): void {
  for (const article of document.querySelectorAll<HTMLElement>(
    'article[data-attentionx-author-tone], article[data-attentionx-post-tone]',
  )) {
    clearArticleSignals(article)
  }
  for (const el of document.querySelectorAll<HTMLElement>(
    '[data-attentionx-profile-tone], [data-attentionx-connect-tone]',
  )) {
    delete el.dataset.attentionxProfileTone
    delete el.dataset.attentionxConnectTone
  }
  removeSignalStylesheet()
}

export function formatTrustScore(
  summary: TrustSummary,
  parts: FormatTrustScoreParts = { text: true, degree: true },
): string | undefined {
  return formatTrustScoreShared(summary, t, parts)
}

/** Tooltip and accessible name of an author chip. Once known, it has the answer. */
export function authorChipLabel(
  summary: TrustSummary | undefined,
  parts: FormatTrustScoreParts,
): string {
  const title = t('content.card.authorChipTitle')
  if (!summary) return title
  return (
    formatTrustScore(summary, parts) ??
    `${title}: ${formatTrustScore(summary, { empty: 'noConnection' })}`
  )
}
