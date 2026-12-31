/**
 * Kind 10002 (NIP-65) relay list: docs/NIP-37909.md § Finding statements.
 * Of somebody else's list only the relays they write to are of interest.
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

/**
 * The user's own list, for others. Only relays that others can use: an address at home or
 * without encryption is refused by them, and would only tell about the user's network.
 */
export function relayListTags(
  relays: readonly string[],
  flags: Readonly<Record<string, { read: boolean; write: boolean }>>,
): string[][] {
  return relays.filter(isPublicRelayUrl).flatMap((url) => {
    const { read, write } = flags[url] ?? { read: true, write: true }
    if (read && write) return [['r', url]]
    if (read) return [['r', url, 'read']]
    return write ? [['r', url, 'write']] : []
  })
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
