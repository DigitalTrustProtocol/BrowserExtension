/**
 * Which keys the user has a backup of. A new key is not on the list, so the
 * reminder comes back when a key is added.
 *
 * @module accounts/saved-keys
 */

import browser from '../vault/browser.ts'
import {
  SAVED_KEYS_KEY,
  savedKeysFromUnknown,
} from '../shared/operator-binding-status.ts'

export async function readSavedKeys(): Promise<Set<string>> {
  const stored = await browser.storage.local.get(SAVED_KEYS_KEY)
  return savedKeysFromUnknown(
    (stored as Record<string, unknown>)[SAVED_KEYS_KEY],
  )
}

export async function markKeysSaved(pubkeys: readonly string[]): Promise<void> {
  const saved = await readSavedKeys()
  const added = pubkeys
    .map((pubkey) => pubkey.toLowerCase())
    .filter((pubkey) => !saved.has(pubkey))
  if (added.length === 0) return
  await browser.storage.local.set({ [SAVED_KEYS_KEY]: [...saved, ...added] })
}
