import type { BindingQueryResult } from '../../../graph/types'

function pushUnique(list: string[], seen: Set<string>, pubkey: string | undefined): void {
  const key = pubkey?.trim().toLowerCase()
  if (!key || seen.has(key)) return
  seen.add(key)
  list.push(key)
}

/**
 * Current binding first (`resolvedSigner`, otherwise a non-empty identity link).
 * Remaining claims follow, without repeating that pubkey.
 */
export function orderedBindingPubkeys(result: BindingQueryResult): string[] {
  const current = (result.resolvedSigner || result.identityLink || '')
    .trim()
    .toLowerCase()
  const seen = new Set<string>()
  const ordered: string[] = []
  if (current) pushUnique(ordered, seen, current)
  for (const row of result.tally ?? []) pushUnique(ordered, seen, row.pubkey)
  for (const row of result.others ?? []) pushUnique(ordered, seen, row.pubkey)
  pushUnique(ordered, seen, result.yours?.pubkey)
  return ordered
}

export function currentBindingPubkey(result: BindingQueryResult): string {
  return (result.resolvedSigner || result.identityLink || '').trim().toLowerCase()
}
