/**
 * Kind 10002 (NIP-65) relay list: docs/NIP-37909.md § Finding statements.
 * Only the relays the author writes to are of interest here.
 */

import type { Event } from 'nostr-tools'
import { isPublicRelayUrl, normalizeRelayUrl } from '../../shared/url'
import { signedEventErrors, tagsNamed } from './addressable-tags'

export const RELAY_LIST_KIND = 10002

export function isValidRelayList(event: Event): boolean {
  return (
    signedEventErrors(event, RELAY_LIST_KIND, {
      contentLimit: Number.MAX_SAFE_INTEGER,
    }).length === 0
  )
}

/** Public relays the author writes to, in list order. No marker means both. */
export function writeRelaysFromList(event: Pick<Event, 'tags'>): string[] {
  const relays = new Set<string>()
  for (const [, value = '', marker] of tagsNamed(event.tags, 'r')) {
    if (marker !== undefined && marker !== '' && marker !== 'write') continue
    const url = normalizeRelayUrl(value)
    if (url && isPublicRelayUrl(url)) relays.add(url)
  }
  return [...relays]
}
