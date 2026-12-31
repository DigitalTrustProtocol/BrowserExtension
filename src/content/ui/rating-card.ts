/**
 * The rating of a post, to read: what it is, and who said it and why. Opens on hover
 * over the star. The window to rate a post has the same head and the same list.
 */

import type { RatingQueryResult } from '../../graph'
import { trustPillStyle, trustPillTones } from '../../shared/trust-pill'
import { isDemoMode } from '../app-mode'
import { t } from '../i18n'
import { loadOthers, viewOthers } from '../others'
import { formatRatingScore, summarizeRating } from '../rating-summary'
import { ratingStore } from '../rating-store'
import { trustDescriptor } from '../trust-helpers'
import { descriptorKey } from '../trust-store'
import type { Target } from '../types'
import { notesPanelIcon, X_FONT } from './icons'
import { popoverGrew } from './popover'
import { attachRestCard, type RestCard } from './rest-card'
import { createSaysList, saysListCss, saysOfOthers, saysOfRating } from './says-list'

export function ratingCardCss(): string {
  return `
  * { box-sizing: border-box; }
  .card {
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    border-radius: 12px;
    background: #ffffff;
    color: #0f1419;
    font-family: ${X_FONT};
    font-size: 13px;
    line-height: 1.4;
    padding: 12px 12px 10px;
    width: min(300px, 85vw);
    /* Three long notes in a low window: the card scrolls, and nothing is cut off. */
    max-height: calc(100vh - 16px);
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .card > * { flex-shrink: 0; }
  :host-context([data-ax-color-scheme="dark"]) .card,
  .card.dark {
    background: #16181c;
    color: #e7e9ea;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .title {
    font-weight: 700;
    font-size: 14px;
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pill {
    ${trustPillStyle()}
    flex-shrink: 0;
    padding: 0 10px;
    height: 22px;
    font-size: 12.5px;
    line-height: 1;
  }
  ${trustPillTones((tone) => `.pill.tone-${tone}`)}
  .count {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    opacity: .7;
  }
  .open-panel {
    flex-shrink: 0;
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
  .open-panel:hover { opacity: 1; }
  .open-panel:disabled { opacity: .5; cursor: default; }
  .open-panel svg { display: block; }
  .demo { font-size: 12px; line-height: 1.35; opacity: .85; }
  ${saysListCss()}
`
}

/** The rating as a pill and the number of ratings, or `title` while there is none. */
export function ratingHeader(options: {
  result: RatingQueryResult | undefined
  title: string
  disabled?: boolean
  onOpenPanel: () => void
}): HTMLElement {
  const { result } = options
  const header = document.createElement('div')
  header.className = 'header'
  const summary = result ? summarizeRating(result) : undefined
  const score = summary ? formatRatingScore(summary) : undefined
  if (result && summary && score !== undefined) {
    const pill = document.createElement('span')
    pill.className = `pill tone-${summary.tone}`
    const count = document.createElement('span')
    count.className = 'count'
    if (result.own) {
      pill.textContent = t('content.rating.pillOwn', { score })
    } else {
      pill.textContent = `${t('content.rating.pill', { score })} · ${result.degree}°`
      count.textContent = t(
        summary.claimCount === 1 ? 'content.rating.countOne' : 'content.rating.count',
        { count: summary.claimCount },
      )
    }
    header.append(pill, count)
  } else {
    const title = document.createElement('div')
    title.className = 'title'
    title.textContent = options.title
    header.append(title)
  }
  const openPanel = document.createElement('button')
  openPanel.type = 'button'
  openPanel.className = 'open-panel'
  openPanel.disabled = options.disabled === true
  openPanel.title = t('content.card.openPanel')
  openPanel.setAttribute('aria-label', t('content.card.openPanel'))
  openPanel.innerHTML = notesPanelIcon(16)
  openPanel.addEventListener('click', options.onOpenPanel)
  header.append(openPanel)
  return header
}

function demoNote(): HTMLElement {
  const note = document.createElement('div')
  note.className = 'demo'
  note.textContent = t('content.demoMadeUp')
  return note
}

export function attachRatingCard(
  anchor: HTMLElement,
  options: { target: () => Target | undefined; onOpenPanel: () => void },
): RestCard {
  const descriptorOf = () => {
    const target = options.target()
    return target && trustDescriptor(target)
  }
  const keyOf = (): string | undefined => {
    const descriptor = descriptorOf()
    return descriptor && descriptorKey(descriptor)
  }
  const isRated = (key: string | undefined): boolean =>
    key !== undefined && (ratingStore.get(key)?.claims.length ?? 0) > 0
  return attachRestCard(anchor, {
    prepare() {
      const descriptor = descriptorOf()
      if (descriptor && isRated(descriptorKey(descriptor))) void loadOthers(descriptor)
    },
    ready() {
      const key = keyOf()
      return key !== undefined && !ratingStore.isLoading(key) && isRated(key)
    },
    mount(container, close) {
      const openPanel = () => {
        close()
        options.onOpenPanel()
      }
      const style = document.createElement('style')
      style.textContent = ratingCardCss()
      const card = document.createElement('div')
      card.className = 'card'
      const list = createSaysList({ onSeeAll: openPanel, onHover: true })
      container.append(style, card)
      const key = keyOf()
      const others = viewOthers(descriptorOf(), (first) => {
        if (key) paint(ratingStore.get(key))
        if (first) popoverGrew()
      })
      const paint = (result: RatingQueryResult | undefined) => {
        if (!result) return
        // The user has stopped trusting everybody who had rated it.
        if (result.claims.length === 0) return close()
        others.refresh()
        list.set(saysOfRating(result), saysOfOthers(others.get(), result), others.get()?.more)
        card.replaceChildren(
          ratingHeader({ result, title: '', onOpenPanel: openPanel }),
          list.host,
          ...(isDemoMode() ? [demoNote()] : []),
        )
      }
      const unsubscribe = key ? ratingStore.subscribe(key, paint) : undefined
      return () => {
        unsubscribe?.()
        others.stop()
        list.destroy()
      }
    },
  })
}
