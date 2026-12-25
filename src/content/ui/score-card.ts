/**
 * The score card: what the trust text on a post means. Opens on hover over that
 * text, in the shared popover. Same score board as in X's user card.
 */

import type { Target } from '../types'
import { createTrustStrip, trustStripCss } from './hovercard'
import { closePopover, openPopover, popoverAnchor } from './popover'

/** A pointer passing by does not open a card. */
export const SCORE_CARD_OPEN_MS = 300
/** Time to cross the gap from the text to the card. */
export const SCORE_CARD_CLOSE_MS = 200

export interface ScoreCardHover {
  /** Closes the card, or cancels one that is about to open. */
  close(): void
  destroy(): void
}

export function attachScoreCard(
  anchor: HTMLElement,
  options: { target: () => Target; onTrust: () => void },
): ScoreCardHover {
  let openTimer: ReturnType<typeof setTimeout> | undefined
  let closeTimer: ReturnType<typeof setTimeout> | undefined

  const clearTimers = () => {
    clearTimeout(openTimer)
    clearTimeout(closeTimer)
    openTimer = undefined
    closeTimer = undefined
  }

  const close = () => {
    clearTimers()
    if (popoverAnchor() === anchor) closePopover()
  }

  const keepOpen = () => {
    clearTimeout(closeTimer)
    closeTimer = undefined
  }

  const closeSoon = () => {
    clearTimers()
    closeTimer = setTimeout(close, SCORE_CARD_CLOSE_MS)
  }

  const open = () => {
    openTimer = undefined
    // An open rating popover is work in progress. Do not replace it.
    if (popoverAnchor() || !anchor.isConnected) return
    openPopover(anchor, (container) => {
      const style = document.createElement('style')
      style.textContent = trustStripCss()
      const strip = createTrustStrip(options.target(), () => {
        close()
        options.onTrust()
      })
      strip.host.style.cssText = 'margin:0;width:300px;color:CanvasText;'
      container.append(style, strip.host)
      container.addEventListener('pointerenter', keepOpen)
      container.addEventListener('pointerleave', closeSoon)
      return () => {
        container.removeEventListener('pointerenter', keepOpen)
        container.removeEventListener('pointerleave', closeSoon)
        strip.destroy()
      }
    })
  }

  const onEnter = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    keepOpen()
    if (openTimer !== undefined || popoverAnchor() === anchor) return
    openTimer = setTimeout(open, SCORE_CARD_OPEN_MS)
  }

  anchor.addEventListener('pointerenter', onEnter)
  anchor.addEventListener('pointerleave', closeSoon)

  return {
    close,
    destroy() {
      close()
      anchor.removeEventListener('pointerenter', onEnter)
      anchor.removeEventListener('pointerleave', closeSoon)
    },
  }
}
