import { nip19 } from 'nostr-tools'
import { normalizeObservedHandle } from '../shared/observed-x-identity'
import type { ObservedXIdentity } from '../shared/observed-x-identity'
import { preferXProfileIconChrome } from '../shared/x-profile-display'
import {
  isXVerifiedType,
  pickXVerifiedChrome,
  type XVerifiedChrome,
} from '../shared/x-verified'
import { nextSeenDays } from '../storage/seen-days'
import type { AvatarRecord } from '../storage/types'

const PUBKEY_HEX = /^[0-9a-f]{64}$/

function normalizeNpub(value: string | undefined): string | undefined {
  if (!value) return undefined
  const trimmed = value.trim().toLowerCase()
  return trimmed.startsWith('npub1') ? trimmed : undefined
}

/** Bio identity link matches the active self-bind pubkey for this X id. */
export function isNostrConfirmed(
  row: Pick<AvatarRecord, 'identityLink'>,
  selfBindPubkey?: string,
): boolean {
  if (!row.identityLink || !selfBindPubkey) return false
  return row.identityLink === selfBindPubkey.toLowerCase()
}

/** Decode an npub to lowercase hex pubkey, or undefined if invalid. */
export function pubkeyFromNpub(npub: string | undefined): string | undefined {
  const normalized = normalizeNpub(npub)
  if (!normalized) return undefined
  try {
    const decoded = nip19.decode(normalized)
    if (decoded.type !== 'npub') return undefined
    return decoded.data.toLowerCase()
  } catch {
    return undefined
  }
}

/** Encode a hex pubkey to lowercase npub, or undefined if invalid. */
export function npubFromPubkey(pubkey: string | undefined): string | undefined {
  if (!pubkey || !PUBKEY_HEX.test(pubkey.toLowerCase())) return undefined
  try {
    return nip19.npubEncode(pubkey.toLowerCase()).toLowerCase()
  } catch {
    return undefined
  }
}

/** One bio observation, reduced to the signer keys it names. */
export interface BioIdentityObservation {
  /** Hex pubkeys parsed from the bio, in bio order. Empty: no npub. */
  pubkeys: readonly string[]
  /**
   * When this bio was current (ms). Undefined when the carrier has no date;
   * such a sighting may fill an empty link but never replaces or clears one.
   */
  asOf?: number
  /** Fallback time stamped on a newly set link when `asOf` is missing. */
  observedAt: number
}

export type IdentityLinkColumns = Pick<
  AvatarRecord,
  'identityLink' | 'identityLinkAt'
>

/**
 * Apply the bio rules to the stored link. Undefined means no change.
 *
 * - A newer observation replaces an older one; an older one is ignored.
 * - A bio that no longer names the stored pubkey clears the link.
 * - Several npubs keep the stored pubkey while it is still present.
 *   Otherwise the first parsed npub wins.
 */
export function nextIdentityLink(
  current: Partial<IdentityLinkColumns> | undefined,
  bio: BioIdentityObservation,
): IdentityLinkColumns | undefined {
  const link = current?.identityLink ?? ''
  const linkAt = current?.identityLinkAt
  if (link !== '') {
    if (bio.asOf === undefined) return undefined
    if (linkAt !== undefined && bio.asOf < linkAt) return undefined
  }
  const first = bio.pubkeys[0]
  if (link !== '' && bio.pubkeys.includes(link)) {
    if (linkAt === bio.asOf) return undefined
    return { identityLink: link, identityLinkAt: bio.asOf }
  }
  if (first === undefined) {
    return link === '' ? undefined : { identityLink: '' }
  }
  return { identityLink: first, identityLinkAt: bio.asOf ?? bio.observedAt }
}

export function preserveXIdentityProfileFields(
  existing: AvatarRecord | undefined,
): Pick<
  AvatarRecord,
  | 'displayName'
  | 'iconPath'
  | 'bannerPath'
  | 'verifiedType'
  | 'affiliationBadgePath'
  | 'affiliationLabel'
> {
  return {
    ...(existing?.displayName ? { displayName: existing.displayName } : {}),
    ...(existing?.iconPath ? { iconPath: existing.iconPath } : {}),
    ...(existing?.bannerPath ? { bannerPath: existing.bannerPath } : {}),
    ...pickXVerifiedChrome(existing),
  }
}

/** Keep the stored identity link, profile, and seen columns on a chrome write. */
export function preserveAvatarFields(
  existing: AvatarRecord | undefined,
): Pick<
  AvatarRecord,
  | 'displayName'
  | 'iconPath'
  | 'bannerPath'
  | 'verifiedType'
  | 'affiliationBadgePath'
  | 'affiliationLabel'
  | 'identityLink'
  | 'identityLinkAt'
  | 'seenDays'
> {
  return {
    ...preserveXIdentityProfileFields(existing),
    identityLink: existing?.identityLink ?? '',
    ...(existing?.identityLinkAt !== undefined
      ? { identityLinkAt: existing.identityLinkAt }
      : {}),
    ...(existing?.seenDays !== undefined ? { seenDays: existing.seenDays } : {}),
  }
}

export function mergeXIdentityProfileFromObservation(
  existing: AvatarRecord | undefined,
  observation: Pick<
    ObservedXIdentity,
    | 'displayName'
    | 'iconPath'
    | 'bannerPath'
    | 'verifiedType'
    | 'affiliationObserved'
    | 'affiliationBadgePath'
    | 'affiliationLabel'
    | 'observedAt'
  >,
): {
  displayName?: string
  iconPath?: string
  bannerPath?: string
  verifiedType?: XVerifiedChrome['verifiedType']
  affiliationBadgePath?: string
  affiliationLabel?: string
  profileChanged: boolean
} {
  const displayName = observation.displayName ?? existing?.displayName
  const iconPath = preferXProfileIconChrome(
    observation.iconPath,
    existing?.iconPath,
  )
  const bannerPath = observation.bannerPath ?? existing?.bannerPath

  const badgesObserved = observation.verifiedType !== undefined
  const verifiedType = badgesObserved
    ? isXVerifiedType(observation.verifiedType)
      ? observation.verifiedType
      : undefined
    : existing?.verifiedType

  const affiliationObserved =
    observation.affiliationObserved === true ||
    observation.affiliationBadgePath !== undefined ||
    observation.affiliationLabel !== undefined
  const affiliationBadgePath = affiliationObserved
    ? observation.affiliationBadgePath
    : existing?.affiliationBadgePath
  const affiliationLabel = affiliationObserved
    ? observation.affiliationLabel
    : existing?.affiliationLabel

  const profileChanged =
    (observation.displayName !== undefined &&
      observation.displayName !== existing?.displayName) ||
    (observation.iconPath !== undefined &&
      iconPath !== existing?.iconPath) ||
    (observation.bannerPath !== undefined &&
      observation.bannerPath !== existing?.bannerPath) ||
    (badgesObserved && verifiedType !== existing?.verifiedType) ||
    (affiliationObserved &&
      (affiliationBadgePath !== existing?.affiliationBadgePath ||
        affiliationLabel !== existing?.affiliationLabel))

  return {
    ...(displayName ? { displayName } : {}),
    ...(iconPath ? { iconPath } : {}),
    ...(bannerPath ? { bannerPath } : {}),
    ...pickXVerifiedChrome({
      verifiedType,
      affiliationBadgePath,
      affiliationLabel,
    }),
    profileChanged,
  }
}

/**
 * Build the next `avatars` row from a page observation.
 * Always bumps `lastSeen`; sets `updatedAt` only when data changes.
 */
export function buildAvatarFromObservation(
  existing: AvatarRecord | undefined,
  observation: ObservedXIdentity,
): { record: AvatarRecord; dataChanged: boolean } {
  const handle =
    normalizeObservedHandle(observation.handle) ??
    observation.handle.trim().replace(/^@/, '').toLowerCase()
  const { displayName, iconPath, bannerPath, profileChanged, ...badges } =
    mergeXIdentityProfileFromObservation(existing, observation)
  const handleChanged =
    !existing || normalizeObservedHandle(existing.handle) !== handle
  const dataChanged = !existing || handleChanged || profileChanged
  const now = observation.observedAt
  const record: AvatarRecord = {
    twitterId: observation.twitterId,
    handle,
    ...preserveAvatarFields(existing),
    ...(displayName ? { displayName } : {}),
    ...(iconPath ? { iconPath } : {}),
    ...(bannerPath ? { bannerPath } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: dataChanged ? now : (existing?.updatedAt ?? now),
    lastSeen: now,
    seenDays: nextSeenDays(existing?.lastSeen, existing?.seenDays, now),
  }
  delete record.verifiedType
  delete record.affiliationBadgePath
  delete record.affiliationLabel
  Object.assign(record, pickXVerifiedChrome(badges))

  return {
    dataChanged,
    record,
  }
}
