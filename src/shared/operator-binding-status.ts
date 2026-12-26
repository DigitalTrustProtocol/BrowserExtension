/**
 * Operator binding completeness: bio and a kind 32011 self-bind.
 * The self-bind is the signed claim that this key is the X account.
 */

export type Kind0CompareResult = 'missing' | 'mismatch' | 'match'

export type BindingMissingIssue = 'unbound' | 'bio' | 'selfBind' | 'backup'

export interface Kind0MetadataLike {
  name?: string
  display_name?: string
  about?: string
  picture?: string
  nip05?: string
  lud16?: string
  website?: string
  banner?: string
}

export interface OperatorBindingCompleteness {
  bound: boolean
  bioOk: boolean
  bioMismatch: boolean
  selfBindOk: boolean
  backupOk: boolean
  complete: boolean
}

function trim(value: string | undefined): string {
  return value?.trim() ?? ''
}

export function normalizeBindingNpub(
  value: string | null | undefined,
): string | undefined {
  const trimmed = value?.trim().toLowerCase()
  return trimmed?.startsWith('npub1') ? trimmed : undefined
}

export function npubsEqual(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = normalizeBindingNpub(a)
  const right = normalizeBindingNpub(b)
  return Boolean(left && right && left === right)
}

/**
 * Kind 0 vs this X user's chrome. Missing kind 0 is not a match.
 */
export function compareKind0ToX(
  kind0: Kind0MetadataLike | null | undefined,
  x: { name?: string; picture?: string; banner?: string },
): Kind0CompareResult {
  const hasKind0 = Boolean(
    kind0 &&
      (trim(kind0.name) ||
        trim(kind0.display_name) ||
        trim(kind0.picture) ||
        trim(kind0.banner) ||
        trim(kind0.about) ||
        trim(kind0.nip05) ||
        trim(kind0.lud16) ||
        trim(kind0.website)),
  )
  if (!hasKind0) return 'missing'
  const name = trim(kind0?.name) || trim(kind0?.display_name)
  const xName = trim(x.name)
  if (xName && name !== xName) return 'mismatch'
  const xPicture = trim(x.picture)
  if (xPicture && trim(kind0?.picture) !== xPicture) return 'mismatch'
  const xBanner = trim(x.banner)
  if (xBanner && trim(kind0?.banner) !== xBanner) return 'mismatch'
  return 'match'
}

export function resolveOperatorBindingCompleteness(input: {
  bound: boolean
  boundNpub?: string | null
  xNpub?: string | null
  /** Active kind 32011 self-bind for this X id whose `p` is the bound key. */
  selfBindOk?: boolean
  backupOk?: boolean
}): OperatorBindingCompleteness {
  const boundNpub = normalizeBindingNpub(input.boundNpub)
  const xNpub = normalizeBindingNpub(input.xNpub)
  const bioOk = Boolean(input.bound && boundNpub && npubsEqual(xNpub, boundNpub))
  const bioMismatch = Boolean(
    input.bound && xNpub && boundNpub && xNpub !== boundNpub,
  )
  const selfBindOk = Boolean(input.bound && input.selfBindOk === true)
  const backupOk = input.backupOk === true
  return {
    bound: input.bound,
    bioOk,
    bioMismatch,
    selfBindOk,
    backupOk,
    complete: Boolean(input.bound && bioOk && selfBindOk && backupOk),
  }
}

export function liveSetupIssues(
  status: OperatorBindingCompleteness,
): BindingMissingIssue[] {
  if (!status.bound) return ['unbound']
  const missing: BindingMissingIssue[] = []
  if (!status.backupOk) missing.push('backup')
  if (!status.bioOk) missing.push('bio')
  if (!status.selfBindOk) missing.push('selfBind')
  return missing
}

export const UNBOUND_COMPLETENESS: OperatorBindingCompleteness = {
  bound: false,
  bioOk: false,
  bioMismatch: false,
  selfBindOk: false,
  backupOk: false,
  complete: false,
}

/** Local list of public keys the user has a backup of. */
export const SAVED_KEYS_KEY = 'attentionxSavedKeys' as const

export function savedKeysFromUnknown(value: unknown): Set<string> {
  return new Set(
    Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === 'string')
      : [],
  )
}
