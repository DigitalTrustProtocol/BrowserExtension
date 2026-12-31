import { t } from '../i18n'
import { isDemoMode, onAppModeChange } from '../app-mode'
import type { TrustQueryResult } from '../../graph'
import { openSidePanel } from '../open-side-panel'
import { viewOthers, type OthersView } from '../others'
import { rememberObservedHandle } from '../scanner'
import { trustDescriptor } from '../trust-helpers'
import { descriptorKey, trustStore } from '../trust-store'
import {
  emptyTrustSummary,
  summarizeTrust,
  toneForResolution,
  type TrustSummary,
} from '../trust-summary'
import { trustScoreBoardView } from '../../shared/trust-score-format'
import type { Target } from '../types'
import {
  handleFromProfileHref,
  profileTargetForHandle,
  twitterIdFromBanner,
  twitterIdFromFollowButton,
  USER_ACTION_TESTID_SELECTOR,
} from './profile-target'
import { notesPanelIcon, warningIcon, X_FONT } from './icons'
import { readDisplayName, TONE_COLORS } from './signals'
import { trustPillStyle, trustPillTones, X_TEXT } from '../../shared/trust-pill'
import { trustLaunchLabelKey } from '../../shared/trust-score-format'
import { cloneAuthorVerifiedBadge } from './verified-badge'
import { openAuthorTrustOrPanel } from './operator-gate'
import { popoverGrew } from './popover'
import { createSaysList, saysListCss, saysOfOthers, saysOfTrust } from './says-list'

const HOST_ATTR = 'data-attentionx-hovercard'
const STYLE_ID = 'attentionx-hovercard-style'
const LEGACY_CARD_SELECTOR = '[data-testid="HoverCard"]'
/**
 * X's newer layout has no test ids. Popups open in a Base UI portal; the user
 * card is the one that links to `/<handle>/following`.
 */
const PORTAL_SELECTOR = '[data-base-ui-portal]'
const PORTAL_POPUP_SELECTOR = '[data-base-ui-focusable]'
const FOLLOWING_LINK_SELECTOR = 'a[href^="/"][href$="/following"]'
const HOVERCARD_SELECTOR = `${LEGACY_CARD_SELECTOR}, ${PORTAL_SELECTOR}`
/**
 * The bottom-left account menu reuses HoverCard. Those rows switch the
 * signed-in login; they are not a user popup.
 */
const ACCOUNT_SWITCHER_SELECTOR = '[data-testid^="AccountSwitcher_"]'
const SCAN_MS = 120

const NON_PROFILE_SEGMENTS = new Set([
  'i',
  'home',
  'explore',
  'search',
  'notifications',
  'messages',
  'settings',
  'compose',
])

function isAccountSwitcherCard(card: HTMLElement): boolean {
  return card.querySelector(ACCOUNT_SWITCHER_SELECTOR) !== null
}

/** The user card inside a portal. Menus, dialogs, and tooltips are not one. */
function userCardInPortal(portal: HTMLElement): HTMLElement | undefined {
  const popup = portal
    .querySelector(FOLLOWING_LINK_SELECTOR)
    ?.closest<HTMLElement>(PORTAL_POPUP_SELECTOR)
  return popup && !popup.hasAttribute('role') ? popup : undefined
}

/** First HoverCard that is a user popup, skipping the account menu. */
function findUserHoverCard(): HTMLElement | undefined {
  for (const found of document.querySelectorAll<HTMLElement>(HOVERCARD_SELECTOR)) {
    if (found.matches(PORTAL_SELECTOR)) {
      const card = userCardInPortal(found)
      if (card) return card
    } else if (!isAccountSwitcherCard(found)) {
      return found
    }
  }
  return undefined
}

function resolveHandle(card: HTMLElement): string | undefined {
  for (const link of card.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')) {
    const handle = handleFromProfileHref(link.getAttribute('href'))
    if (handle && !NON_PROFILE_SEGMENTS.has(handle)) return handle
  }
  return undefined
}

function findAction(card: HTMLElement): HTMLElement | undefined {
  return (
    card.querySelector<HTMLElement>(USER_ACTION_TESTID_SELECTOR) ??
    card.querySelector<HTMLElement>('[data-testid="userActions"] button') ??
    card.querySelector<HTMLElement>('button[role="button"]') ??
    card.querySelector<HTMLElement>(FOLLOWING_LINK_SELECTOR) ??
    undefined
  )
}

/**
 * The HoverCard child that contains Follow/avatar/bio — the subtree X uses for
 * mouseleave containment. Content appended here stays "inside" the card.
 */
function findHoverSafeRoot(card: HTMLElement): HTMLElement | undefined {
  const action = findAction(card)
  if (!action) return undefined
  let el: HTMLElement | null = action
  while (el && el.parentElement && el.parentElement !== card) {
    el = el.parentElement
  }
  return el ?? undefined
}

/** Styles of the trust strip, for a document or a shadow root. */
export function trustStripCss(): string {
  return `
    [${HOST_ATTR}] {
      display: block;
      position: relative;
      margin: 8px 12px 12px;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
      background: color-mix(in srgb, Canvas 94%, #1d9bf0 6%);
      color: inherit;
      font-family: ${X_FONT};
      font-size: 13px;
      line-height: 1.4;
      box-sizing: border-box;
    }
    [${HOST_ATTR}] .ax-body {
      margin: 0 0 8px;
    }
    [${HOST_ATTR}] .ax-unresolved {
      margin: 0;
      padding-inline-end: 36px;
      font-size: 13px;
      line-height: 1.35;
      opacity: .85;
    }
    [${HOST_ATTR}] .ax-scoreboard {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    [${HOST_ATTR}] .ax-score-percent {
      margin: 0;
      font-size: 22px;
      font-weight: 800;
      line-height: 1.1;
      letter-spacing: -0.03em;
    }
    [${HOST_ATTR}] .ax-verdict {
      ${trustPillStyle()}
      align-self: flex-start;
      /* The button of the panel is in this corner. */
      max-width: calc(100% - 36px);
      margin: 0 0 6px;
      padding: 0 10px;
      height: 22px;
      font-size: 12.5px;
      line-height: 1;
    }
    ${trustPillTones((tone) => `[${HOST_ATTR}] .ax-verdict.tone-${tone}`)}
    [${HOST_ATTR}] .ax-score-percent.tone-trust { color: ${TONE_COLORS.trust}; }
    [${HOST_ATTR}] .ax-score-percent.tone-question { color: ${TONE_COLORS.question}; }
    [${HOST_ATTR}] .ax-score-percent.tone-misleading { color: ${TONE_COLORS.misleading}; }
    [${HOST_ATTR}] .ax-warn-sign {
      display: inline-flex;
      vertical-align: -2px;
      margin-left: 5px;
      color: ${TONE_COLORS.question};
    }
    [${HOST_ATTR}] .ax-warn-sign[hidden] { display: none; }
    [${HOST_ATTR}] .ax-warning {
      margin: 0 0 4px;
      font-size: 12px;
      line-height: 1.35;
    }
    [${HOST_ATTR}] .ax-score-heading {
      margin: 0;
      font-size: 12px;
      line-height: 1.3;
      opacity: .75;
    }
    [${HOST_ATTR}] .ax-score-rows {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 8px;
    }
    [${HOST_ATTR}] .ax-score-row {
      display: grid;
      grid-template-columns: auto auto 1fr;
      grid-template-rows: auto auto;
      column-gap: 8px;
      row-gap: 4px;
      justify-items: start;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.2;
    }
    [${HOST_ATTR}] .ax-score-text { display: contents; }
    [${HOST_ATTR}] .ax-score-label { grid-column: 1; grid-row: 1; }
    [${HOST_ATTR}] .ax-score-count {
      grid-column: 2;
      grid-row: 1;
      font-variant-numeric: tabular-nums;
      text-align: left;
    }
    [${HOST_ATTR}] .ax-score-track {
      grid-column: 1 / -1;
      grid-row: 2;
      display: block;
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 12%, transparent);
      overflow: hidden;
      justify-self: stretch;
    }
    [${HOST_ATTR}] .ax-score-fill {
      display: block;
      height: 100%;
      border-radius: inherit;
    }
    [${HOST_ATTR}] .ax-score-row.trust .ax-score-fill { background: ${TONE_COLORS.trust}; }
    [${HOST_ATTR}] .ax-score-row.distrust .ax-score-fill { background: ${TONE_COLORS.misleading}; }
    [${HOST_ATTR}] .ax-score-total {
      margin: 4px 0 0;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
    }
    [${HOST_ATTR}] .ax-score-neutral {
      margin: 6px 0 0;
      font-size: 11px;
      opacity: .75;
      line-height: 1.35;
    }
    [${HOST_ATTR}] .ax-demo-notice {
      margin: 6px 0 0;
      font-size: 12px;
      opacity: .85;
      line-height: 1.35;
      white-space: pre-line;
    }
    [${HOST_ATTR}] .ax-open-dialog {
      margin: 0;
      box-sizing: border-box;
      min-height: 32px;
      width: 100%;
      padding: 0 16px;
      /* It only opens the dialog. The colors of an answer would say it is one. */
      border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 9999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      background: transparent;
      color: ${X_TEXT};
      font-family: inherit;
      font-size: 14px;
      font-weight: 700;
      line-height: 1;
    }
    [${HOST_ATTR}] .ax-open-dialog:hover:not(:disabled) {
      background: color-mix(in srgb, currentColor 10%, transparent);
    }
    [${HOST_ATTR}] .ax-open-dialog:disabled {
      opacity: .4;
      cursor: not-allowed;
    }
    [${HOST_ATTR}] .ax-open-panel {
      position: absolute;
      top: 8px;
      right: 8px;
      width: 28px;
      height: 28px;
      margin: 0;
      padding: 0;
      border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
      border-radius: 999px;
      background: transparent;
      color: inherit;
      cursor: pointer;
      display: inline-grid;
      place-items: center;
      opacity: 0.85;
    }
    [${HOST_ATTR}] .ax-open-panel:hover:not(:disabled) { opacity: 1; }
    [${HOST_ATTR}] .ax-open-panel:disabled { opacity: .4; cursor: not-allowed; }
    [${HOST_ATTR}] .ax-open-panel svg { display: block; pointer-events: none; }
    /* With the people below it, the count is one line and one bar. */
    [${HOST_ATTR}].ax-with-says {
      max-height: calc(100vh - 16px);
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    [${HOST_ATTR}].ax-with-says :is(.ax-score-percent, .ax-score-total) { display: none; }
    [${HOST_ATTR}].ax-with-says .ax-body { margin-bottom: 12px; }
    [${HOST_ATTR}].ax-with-says .ax-score-rows:not([hidden]) {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px 0;
    }
    [${HOST_ATTR}].ax-with-says .ax-score-row { display: contents; }
    [${HOST_ATTR}].ax-with-says .ax-score-text {
      grid-row: 1;
      display: flex;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.2;
    }
    [${HOST_ATTR}].ax-with-says .distrust .ax-score-text { justify-content: flex-end; }
    [${HOST_ATTR}].ax-with-says .ax-score-track { grid-row: 2; }
    [${HOST_ATTR}].ax-with-says .distrust .ax-score-track { background: transparent; }
    [${HOST_ATTR}].ax-with-says .distrust .ax-score-fill { margin-inline-start: auto; }
    [${HOST_ATTR}] .ax-says { margin-top: 10px; }
  `
}

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = trustStripCss()
  document.documentElement.append(style)
}

function setText(el: HTMLElement | null, text: string, hidden = false): void {
  if (!el) return
  if (el.textContent === text && el.hidden === hidden) return
  el.textContent = text
  el.hidden = hidden
}

function paintScoreBoard(host: HTMLElement, summary: TrustSummary): void {
  const view = trustScoreBoardView(summary, t)
  const tone = `tone-${summary.tone}`
  const percent = host.querySelector<HTMLElement>('.ax-score-percent')
  if (percent) {
    const nextClass = `ax-score-percent tone-${toneForResolution(view.percentResolution)}`
    if (percent.className !== nextClass) percent.className = nextClass
    setText(percent, view.percentLabel, !view.percentLabel)
  }
  const verdict = host.querySelector<HTMLElement>('.ax-verdict')
  if (verdict) {
    const nextClass = `ax-verdict ${tone}`
    if (verdict.className !== nextClass) verdict.className = nextClass
    setText(verdict.querySelector('.ax-verdict-text'), view.verdict)
    const sign = verdict.querySelector<HTMLElement>('.ax-warn-sign')
    if (sign && sign.hidden !== !view.warning) sign.hidden = !view.warning
  }
  setText(
    host.querySelector<HTMLElement>('.ax-warning'),
    view.warning ?? '',
    !view.warning,
  )
  setText(
    host.querySelector<HTMLElement>('.ax-score-heading'),
    view.heading ?? '',
    !view.heading,
  )
  const rows = host.querySelector<HTMLElement>('.ax-score-rows')
  if (rows && rows.hidden !== !view.showBars) rows.hidden = !view.showBars
  const trustFill = host.querySelector<HTMLElement>('.ax-score-row.trust .ax-score-fill')
  const distrustFill = host.querySelector<HTMLElement>(
    '.ax-score-row.distrust .ax-score-fill',
  )
  const trustCount = host.querySelector<HTMLElement>(
    '.ax-score-row.trust .ax-score-count',
  )
  const distrustCount = host.querySelector<HTMLElement>(
    '.ax-score-row.distrust .ax-score-count',
  )
  const trustLabel = host.querySelector<HTMLElement>(
    '.ax-score-row.trust .ax-score-label',
  )
  const distrustLabel = host.querySelector<HTMLElement>(
    '.ax-score-row.distrust .ax-score-label',
  )
  setText(trustLabel, view.trust.label)
  setText(distrustLabel, view.distrust.label)
  setText(trustCount, String(view.trust.count))
  setText(distrustCount, String(view.distrust.count))
  const trustWidth = `${view.trust.widthPct}%`
  const distrustWidth = `${view.distrust.widthPct}%`
  if (trustFill && trustFill.style.width !== trustWidth) {
    trustFill.style.width = trustWidth
  }
  if (distrustFill && distrustFill.style.width !== distrustWidth) {
    distrustFill.style.width = distrustWidth
  }
  setText(
    host.querySelector<HTMLElement>('.ax-score-total'),
    view.total ?? '',
    !view.total,
  )
  setText(
    host.querySelector<HTMLElement>('.ax-score-neutral'),
    view.footnote ?? '',
    !view.footnote,
  )
}

/**
 * The score board with its Trust and Notes buttons, for one user. With `says` it also
 * lists the people behind the count, which X's own user card has no room for.
 */
export function createTrustStrip(
  target: Target,
  onTrust: () => void,
  options: { says?: boolean } = {},
): {
  host: HTMLElement
  destroy(): void
} {
  const host = document.createElement('div')
  host.setAttribute(HOST_ATTR, 'true')
  const panelLabel = t('content.card.openPanel')
  host.innerHTML = `
    <button type="button" class="ax-open-panel" title="${panelLabel}" aria-label="${panelLabel}">${notesPanelIcon(16)}</button>
    <div class="ax-body">
      <p class="ax-unresolved" hidden></p>
      <div class="ax-scoreboard">
        <div class="ax-verdict"><span class="ax-verdict-text"></span><span class="ax-warn-sign" hidden>${warningIcon()}</span></div>
        <div class="ax-warning" hidden></div>
        <div class="ax-score-heading" hidden></div>
        <div class="ax-score-percent"></div>
        <div class="ax-score-rows">
          <div class="ax-score-row trust">
            <span class="ax-score-text"><span class="ax-score-label"></span><span class="ax-score-count"></span></span>
            <span class="ax-score-track" aria-hidden="true"><span class="ax-score-fill"></span></span>
          </div>
          <div class="ax-score-row distrust">
            <span class="ax-score-text"><span class="ax-score-label"></span><span class="ax-score-count"></span></span>
            <span class="ax-score-track" aria-hidden="true"><span class="ax-score-fill"></span></span>
          </div>
        </div>
        <div class="ax-score-total"></div>
        <div class="ax-score-neutral"></div>
      </div>
      <div class="ax-demo-notice" hidden role="status"></div>
    </div>
    <button type="button" class="ax-open-dialog" aria-haspopup="dialog"></button>
  `

  let summary = emptyTrustSummary()
  const descriptor = trustDescriptor(target)
  let unsubscribe: (() => void) | undefined
  let others: OthersView | undefined
  const openPanel = () => {
    if (!descriptor) return
    void openSidePanel({
      subject: descriptor.subject,
      ...(descriptor.context !== undefined
        ? { context: descriptor.context }
        : {}),
    }).catch(() => {
      /* Notes surfaces the failure after the panel opens. */
    })
  }
  const says = options.says ? createSaysList({ onSeeAll: openPanel, onHover: true }) : undefined
  if (says) {
    host.classList.add('ax-with-says')
    const style = document.createElement('style')
    style.textContent = saysListCss()
    host.prepend(style)
    host.querySelector('.ax-scoreboard')?.after(says.host)
  }

  const paint = () => {
    const board = host.querySelector<HTMLElement>('.ax-scoreboard')
    const unresolved = host.querySelector<HTMLElement>('.ax-unresolved')
    if (!descriptor) {
      if (board) board.hidden = true
      setText(unresolved, t('content.profileUnresolved'))
    } else {
      if (board) board.hidden = false
      if (unresolved) unresolved.hidden = true
      paintScoreBoard(host, summary)
    }
    const demoNotice = host.querySelector<HTMLElement>('.ax-demo-notice')
    if (demoNotice) {
      const demo = isDemoMode()
      demoNotice.hidden = !demo
      demoNotice.textContent = demo ? t('content.demoNotice') : ''
    }
    const button = host.querySelector<HTMLButtonElement>('.ax-open-dialog')
    if (button) {
      button.disabled = !descriptor
      setText(button, t(trustLaunchLabelKey(summary.direct !== undefined)))
    }
    const panel = host.querySelector<HTMLButtonElement>('.ax-open-panel')
    if (panel) panel.disabled = !descriptor
  }

  if (descriptor) {
    const key = descriptorKey(descriptor)
    const cached = trustStore.get(key)
    if (cached) summary = summarizeTrust(cached)
    const paintSays = (result: TrustQueryResult | undefined) =>
      says?.set(saysOfTrust(result), saysOfOthers(others?.get(), result), others?.get()?.more)
    if (says) {
      others = viewOthers(descriptor, (first) => {
        paintSays(trustStore.get(key))
        if (first) popoverGrew()
      })
    }
    paintSays(cached)
    unsubscribe = trustStore.subscribe(key, (result) => {
      summary = result ? summarizeTrust(result) : emptyTrustSummary()
      others?.refresh()
      paintSays(result)
      paint()
    })
    trustStore.request(key, descriptor)
  }
  paint()

  const unsubscribeMode = onAppModeChange(() => paint())

  host.addEventListener('click', (event) => {
    const panel = (event.target as Element).closest<HTMLButtonElement>(
      '.ax-open-panel',
    )
    if (panel) {
      event.preventDefault()
      event.stopPropagation()
      if (!panel.disabled) openPanel()
      return
    }
    const button = (event.target as Element).closest<HTMLButtonElement>(
      '.ax-open-dialog',
    )
    if (!button || button.disabled) return
    event.preventDefault()
    event.stopPropagation()
    onTrust()
  })

  return {
    host,
    destroy() {
      unsubscribe?.()
      unsubscribeMode()
      others?.stop()
      says?.destroy()
      host.remove()
    },
  }
}

/**
 * Embeds the full trust strip inside X's hover-safe content root (the same
 * subtree Follow lives in) so mouseleave still treats the strip as inside.
 */
export class HoverCardAugmentor {
  #enabled = false
  #observer?: MutationObserver
  #scanTimer: ReturnType<typeof setTimeout> | undefined
  #mounted?: {
    card: HTMLElement
    host: HTMLElement
    key: string
    /** X's answer with the numeric id can come after the card. */
    waitsForId: boolean
    destroy(): void
  }

  start(): void {
    this.setEnabled(true)
  }

  stop(): void {
    this.setEnabled(false)
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled
    if (!enabled) {
      this.#tearDown()
      this.#observer?.disconnect()
      this.#observer = undefined
      if (this.#scanTimer !== undefined) clearTimeout(this.#scanTimer)
      this.#scanTimer = undefined
      return
    }
    ensureStyles()
    this.#scan()
    if (!this.#observer) {
      // Only HoverCard subtree insert/removal or churn inside a visible card
      // can change the scan result. Timeline mutations must not trigger the
      // full-document HoverCard query.
      this.#observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.type !== 'childList') continue
          const target = mutation.target
          if (
            target instanceof HTMLElement &&
            target.closest(HOVERCARD_SELECTOR)
          ) {
            this.#scheduleScan()
            return
          }
          for (const node of [
            ...mutation.addedNodes,
            ...mutation.removedNodes,
          ]) {
            if (!(node instanceof HTMLElement)) continue
            if (
              node.matches(HOVERCARD_SELECTOR) ||
              node.querySelector(HOVERCARD_SELECTOR)
            ) {
              this.#scheduleScan()
              return
            }
          }
        }
      })
      this.#observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      })
    }
  }

  destroy(): void {
    this.setEnabled(false)
  }

  /** The page learned numeric ids. An open card may have waited for one. */
  onIdentities(): void {
    if (this.#mounted?.waitsForId) this.#scheduleScan()
  }

  /** Non-resetting 120 ms debounce — same pattern as ArticleScanner. */
  #scheduleScan(): void {
    if (!this.#enabled) return
    if (this.#scanTimer !== undefined) return
    this.#scanTimer = setTimeout(() => {
      this.#scanTimer = undefined
      this.#scan()
    }, SCAN_MS)
  }

  #tearDown(): void {
    this.#mounted?.destroy()
    this.#mounted = undefined
  }

  #scan(): void {
    if (!this.#enabled) return
    const card = findUserHoverCard()
    if (!card) {
      this.#tearDown()
      return
    }
    const handle = resolveHandle(card)
    if (!handle) {
      this.#tearDown()
      return
    }
    const root = findHoverSafeRoot(card)
    if (!root) return
    const twitterId =
      twitterIdFromFollowButton(card) ?? twitterIdFromBanner(card)
    if (twitterId) rememberObservedHandle(handle, twitterId)
    const target = profileTargetForHandle(handle, twitterId)
    const key = `${handle}:${target.twitterId ?? ''}`
    if (
      this.#mounted?.card === card &&
      this.#mounted.key === key &&
      this.#mounted.host.isConnected
    ) {
      return
    }
    this.#tearDown()
    const strip = createTrustStrip(target, () => {
      const displayName = readDisplayName(card)
      const verifiedBadge = cloneAuthorVerifiedBadge(card)
      openAuthorTrustOrPanel({
        target,
        variant: 'author',
        title:
          displayName || (target.handle ? `@${target.handle}` : undefined),
        ...(verifiedBadge ? { verifiedBadge } : {}),
      })
    })
    root.append(strip.host)
    this.#mounted = {
      card,
      host: strip.host,
      key,
      waitsForId: target.twitterId === undefined,
      destroy: () => strip.destroy(),
    }
  }
}
