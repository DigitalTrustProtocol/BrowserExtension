import type { TrustTone } from '../types'
import { t } from '../i18n'
import { X_FONT } from './icons'
import { trustPillStyle, trustPillTones } from '../../shared/trust-pill'

type ScoreSize = 'hero' | 'row' | 'rail'

/** The pill is lower than X's line (20px in lists, 24px on a profile), so nothing of X moves. */
const SIZES: Record<ScoreSize, { height: number; font: number; padding: number; margin: number }> = {
  hero: { height: 20, font: 13, padding: 10, margin: 0 },
  row: { height: 18, font: 12, padding: 8, margin: 6 },
  rail: { height: 16, font: 11, padding: 6, margin: 4 },
}

function scoreStyle(size: ScoreSize): string {
  const { height, font, padding, margin } = SIZES[size]
  return `
  :host {
    display: inline-flex;
    align-items: center;
    flex: 0 0 auto;
    text-decoration: none;
  }
  .score {
    ${trustPillStyle()}
    appearance: none;
    height: ${height}px;
    margin: 0 0 0 ${margin}px;
    padding: 0 ${padding}px;
    font-family: ${X_FONT};
    font-size: ${font}px;
    font-style: normal;
    line-height: 1;
    cursor: pointer;
    -webkit-font-smoothing: antialiased;
  }
  .score:hover,
  .score:focus-visible {
    background: color-mix(in srgb, currentColor 12%, transparent);
  }
  .score[hidden] { display: none; }
  ${trustPillTones((tone) => `:host(.tone-${tone}) .score`)}
  :host(.hidden) { display: none; }
`
}

function hostCssText(size: ScoreSize): string {
  const { height, font } = SIZES[size]
  return [
    'display:inline-flex',
    'align-items:center',
    'align-self:center',
    'flex:0 0 auto',
    'position:relative',
    'z-index:2',
    'margin:0',
    'padding:0',
    `height:${height}px`,
    `max-height:${height}px`,
    `line-height:${height}px`,
    'vertical-align:middle',
    'text-decoration:none',
    'pointer-events:auto',
    `font-family:${X_FONT}`,
    `font-size:${font}px`,
  ].join(';')
}

export interface TrustScoreLabel {
  host: HTMLElement
  set(text: string | undefined, tone: TrustTone): void
  setOnOpenPath(handler: (() => void) | undefined): void
  destroy(): void
}

/** The trust pill next to a name. */
export function createTrustScoreLabel(options?: {
  /** In a list: lower than X's line. */
  compact?: boolean
  /** Narrow UserRail: the degree only, does not grow the name row. */
  rail?: boolean
  /** A score card opens on hover, so no tooltip on top of it. */
  hoverCard?: boolean
}): TrustScoreLabel {
  const size: ScoreSize = options?.rail ? 'rail' : options?.compact ? 'row' : 'hero'
  const host = document.createElement('span')
  host.dataset.attentionxScore = 'true'
  host.className = 'hidden'
  host.style.cssText = hostCssText(size)
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `
    <style>${scoreStyle(size)}</style>
    <button type="button" class="score" hidden ${options?.hoverCard ? '' : `title="${t('content.card.openPanel')}"`} aria-label="${t('content.card.openPanel')}"></button>
  `
  const score = root.querySelector('.score') as HTMLButtonElement
  let onOpenPath: (() => void) | undefined

  // Host-level capture: document hit-testing often lands on this span, not
  // the shadow button. Activate on pointerdown so X cannot swallow the click.
  let suppressClick = false
  let suppressTimer: ReturnType<typeof setTimeout> | undefined
  const onHostPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.stopImmediatePropagation()
    suppressClick = true
    if (suppressTimer !== undefined) clearTimeout(suppressTimer)
    suppressTimer = setTimeout(() => {
      suppressTimer = undefined
      suppressClick = false
    }, 400)
    onOpenPath?.()
  }
  const onHostClick = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
    if (suppressClick) return
    onOpenPath?.()
  }
  host.addEventListener('pointerdown', onHostPointerDown, true)
  host.addEventListener('click', onHostClick, true)

  return {
    host,
    set(text, tone) {
      const nextText = text ?? ''
      const nextClass = text ? `tone-${tone}` : 'hidden'
      const aria = text
        ? `${t('content.card.openPanel')}: ${text}`
        : t('content.card.openPanel')
      if (
        host.className === nextClass &&
        score.hidden === !text &&
        score.textContent === nextText &&
        score.getAttribute('aria-label') === aria
      ) {
        return
      }
      host.className = nextClass
      if (score.textContent !== nextText) score.textContent = nextText
      score.hidden = !text
      if (score.getAttribute('aria-label') !== aria) {
        score.setAttribute('aria-label', aria)
      }
    },
    setOnOpenPath(handler) {
      onOpenPath = handler
    },
    destroy() {
      if (suppressTimer !== undefined) clearTimeout(suppressTimer)
      host.removeEventListener('pointerdown', onHostPointerDown, true)
      host.removeEventListener('click', onHostClick, true)
      host.remove()
    },
  }
}
