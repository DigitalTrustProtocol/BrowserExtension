/**
 * Does a key exist only in this browser? Pure, so popup and worker agree.
 *
 * @module accounts/unsaved-key
 */

import { isWritableNostrAccount } from './x-binding.ts'

/** A key the recovery file can hold: not watch-only, not a remote signer. */
export function isRecoverableKey(account: {
  readOnly?: boolean
  type?: string
}): boolean {
  return isWritableNostrAccount(account) && account.type !== 'nip46'
}

export function isUnsavedKey(
  account: { pubkey?: string; readOnly?: boolean; type?: string },
  saved: ReadonlySet<string>,
): boolean {
  return (
    Boolean(account.pubkey) &&
    isRecoverableKey(account) &&
    !saved.has((account.pubkey ?? '').toLowerCase())
  )
}

export function hasUnsavedKey(
  accounts: ReadonlyArray<{
    pubkey?: string
    readOnly?: boolean
    type?: string
  }>,
  saved: ReadonlySet<string>,
): boolean {
  return accounts.some((account) => isUnsavedKey(account, saved))
}
