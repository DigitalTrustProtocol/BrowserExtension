import {
  isXNumericId,
  normalizeObservedHandle,
} from './observed-x-identity'

export interface XAccount {
  handle: string
  twitterId: string
}

export interface ActiveXAccountReport {
  handle: string
  twitterId?: string
  detectedAt: number
  /** Public display name from SideNav / profile chrome. */
  displayName?: string
  /** Canonical HTTPS pbs.twimg.com avatar URL, or a legacy path stem. */
  iconPath?: string
}

/** Result of publishing the kind 37911 self-bind of the active X account. */
export type XBindingPublishResult = {
  status: 'published' | 'already_published'
  eventId?: string
  npub: string
  handle: string
  twitterId: string
  deliveryStatus?: 'complete' | 'partial' | 'pending' | 'failed'
}

export function normalizeXAccount(handle: string, twitterId: string): XAccount {
  const normalized = normalizeObservedHandle(handle)
  if (!normalized) throw new Error('Invalid X handle')
  if (!isXNumericId(twitterId)) throw new Error('Invalid X account ID')
  return { handle: normalized, twitterId }
}

export function accountsMatch(
  active: { handle?: string; twitterId?: string } | undefined,
  destination: XAccount,
): active is XAccount {
  if (!active?.handle || !active.twitterId) return false
  const handle = normalizeObservedHandle(active.handle)
  return (
    handle === destination.handle && active.twitterId === destination.twitterId
  )
}
