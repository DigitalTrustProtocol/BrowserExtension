import { twitterIdFromTwidCookie } from '../active-account'
import {
  openSidePanel,
  postPanelChrome,
  type PostPanelChrome,
} from '../open-side-panel'
import { hasWritableOperatorKey } from '../operator-key'
import { trustDescriptor } from '../trust-helpers'
import type { Target } from '../types'
import { openRatingPopover } from './rating-popover'
import { openTrustDialog, type TrustDialogOptions } from './trust-dialog'

function openPanelForTarget(
  target: Target,
  postChrome?: PostPanelChrome,
): void {
  const descriptor = trustDescriptor(target)
  if (!descriptor) return
  void openSidePanel({
    subject: descriptor.subject,
    context: descriptor.context,
    ...(postChrome ? { postChrome } : {}),
  }).catch(() => {
    /* Notes surface failures after the panel opens. */
  })
}

/**
 * Author chip / hovercard / profile: panel when there is no writable key, and
 * for your own account, which the panel shows without trust buttons.
 */
export function openAuthorTrustOrPanel(
  options: TrustDialogOptions,
): void {
  const { twitterId } = options.target
  if (
    !hasWritableOperatorKey() ||
    (twitterId !== undefined && twitterId === twitterIdFromTwidCookie())
  ) {
    openPanelForTarget(options.target)
    return
  }
  openTrustDialog(options)
}

/** Post star: panel when there is no writable key. */
export function openPostRatingOrPanel(options: {
  target: Target
  anchor: HTMLElement
  title?: string
  /** Of a protected account: its words do not leave the page. */
  locked?: boolean
  onCommitted?: () => void
}): void {
  const chrome = postPanelChrome(options.target, options.title, options.locked)
  if (!hasWritableOperatorKey()) {
    openPanelForTarget(options.target, chrome)
    return
  }
  openRatingPopover({
    target: options.target,
    anchor: options.anchor,
    ...(options.title ? { title: options.title } : {}),
    ...(chrome ? { postChrome: chrome } : {}),
    ...(options.onCommitted ? { onCommitted: options.onCommitted } : {}),
  })
}
