/**
 * A card that opens when the pointer rests on a part of the page, in the shared
 * popover. It has nothing to fill in, and closes when the pointer leaves, unless the user
 * has opened somebody from it in the panel (`pinPopover`).
 */

import { closePopover, isPopoverPinned, openPopover, popoverAnchor } from './popover'

/** A pointer passing by does not open a card. */
export const REST_CARD_OPEN_MS = 300
/** What takes time is asked for a little earlier, so the card opens complete. */
export const REST_CARD_PREPARE_MS = 120
/** Time to cross the gap from the page to the card. */
export const REST_CARD_CLOSE_MS = 200

export interface RestCard {
  /** Closes the card, or cancels one that is about to open. */
  close(): void
  destroy(): void
}

export function attachRestCard(
  anchor: HTMLElement,
  options: {
    /** False when there is nothing to show. The card stays closed. */
    ready?: () => boolean
    /** Called once the pointer seems to stay, before the card opens. */
    prepare?: () => void
    mount: (container: HTMLElement, close: () => void) => () => void
  },
): RestCard {
  let prepareTimer: ReturnType<typeof setTimeout> | undefined
  let openTimer: ReturnType<typeof setTimeout> | undefined
  let closeTimer: ReturnType<typeof setTimeout> | undefined

  const clearTimers = () => {
    clearTimeout(prepareTimer)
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
    if (popoverAnchor() === anchor && isPopoverPinned()) return
    closeTimer = setTimeout(close, REST_CARD_CLOSE_MS)
  }

  const open = () => {
    openTimer = undefined
    // An open rating popover is work in progress. Do not replace it.
    if (popoverAnchor() || !anchor.isConnected) return
    if (options.ready && !options.ready()) return
    openPopover(anchor, (container) => {
      const unmount = options.mount(container, close)
      container.addEventListener('pointerenter', keepOpen)
      container.addEventListener('pointerleave', closeSoon)
      return () => {
        container.removeEventListener('pointerenter', keepOpen)
        container.removeEventListener('pointerleave', closeSoon)
        unmount()
      }
    })
  }

  const onEnter = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    keepOpen()
    if (openTimer !== undefined || popoverAnchor() === anchor) return
    if (options.prepare) prepareTimer = setTimeout(options.prepare, REST_CARD_PREPARE_MS)
    openTimer = setTimeout(open, REST_CARD_OPEN_MS)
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
