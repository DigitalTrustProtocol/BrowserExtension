import { isDemoWotChainTwitterId } from '../shared/demo-actor-key'
import { isNostrConfirmed } from './x-identity-row'
import type { XIdentityDisplay } from '../shared/contracts'
import { pickXVerifiedChrome } from '../shared/x-verified'
import type { AvatarRecord } from '../storage/types'

/** Live signed-in X chrome (session / ActiveXAccountReport). */
export interface XIdentityLiveChrome {
  twitterId?: string
  displayName?: string
  handle?: string
  iconPath?: string
}

export function xIdentityDisplayHasChrome(
  display: XIdentityDisplay | undefined,
): display is XIdentityDisplay {
  return Boolean(display?.iconPath || display?.displayName || display?.handle)
}

function compactXIdentityDisplay(
  display: XIdentityDisplay,
): XIdentityDisplay {
  return {
    ...(display.twitterId ? { twitterId: display.twitterId } : {}),
    ...(display.displayName ? { displayName: display.displayName } : {}),
    ...(display.handle ? { handle: display.handle } : {}),
    ...(display.iconPath ? { iconPath: display.iconPath } : {}),
    ...pickXVerifiedChrome(display),
    ...(display.nostrConfirmed ? { nostrConfirmed: true } : {}),
    ...(display.identityLink ? { identityLink: display.identityLink } : {}),
    ...(display.identityLink && display.identityLinkAt !== undefined
      ? { identityLinkAt: display.identityLinkAt }
      : {}),
  }
}

/** Heap chrome for one `avatars` row, including the bio identity link. */
export function xIdentityDisplayFromRow(
  row: Pick<
    AvatarRecord,
    | 'twitterId'
    | 'displayName'
    | 'handle'
    | 'iconPath'
    | 'verifiedType'
    | 'affiliationBadgePath'
    | 'affiliationLabel'
    | 'identityLink'
    | 'identityLinkAt'
  >,
  selfBindPubkey?: string,
): XIdentityDisplay {
  return compactXIdentityDisplay({
    twitterId: row.twitterId,
    ...(row.displayName ? { displayName: row.displayName } : {}),
    ...(row.handle ? { handle: row.handle } : {}),
    ...(row.iconPath ? { iconPath: row.iconPath } : {}),
    ...pickXVerifiedChrome(row),
    ...(isNostrConfirmed(row, selfBindPubkey) ? { nostrConfirmed: true } : {}),
    identityLink: row.identityLink,
    ...(row.identityLinkAt !== undefined
      ? { identityLinkAt: row.identityLinkAt }
      : {}),
  })
}

/**
 * Demo graph/panel check for the Elon → NASA spine only.
 * Live mode leaves `nostrConfirmed` as the real bio + kind 37911 match.
 */
export function withDemoChainNostrConfirmed(
  display: XIdentityDisplay,
  demo: boolean,
): XIdentityDisplay {
  if (!demo || display.nostrConfirmed) return display
  if (!isDemoWotChainTwitterId(display.twitterId)) return display
  return { ...display, nostrConfirmed: true }
}

export function xIdentityDisplayFromLiveChrome(
  live: XIdentityLiveChrome | undefined,
): XIdentityDisplay | undefined {
  if (!live) return undefined
  const twitterId = live.twitterId?.trim()
  if (!twitterId) return undefined
  const display = compactXIdentityDisplay({
    twitterId,
    ...(live.displayName ? { displayName: live.displayName } : {}),
    ...(live.handle ? { handle: live.handle } : {}),
    ...(live.iconPath ? { iconPath: live.iconPath } : {}),
  })
  return display.twitterId ? display : undefined
}

/**
 * Primary wins when set; fallback fills gaps. Used so signed-in session
 * chrome can complete (or override empty) xIdentities display fields.
 */
export function fillXIdentityDisplayGaps(
  primary: XIdentityDisplay | undefined,
  fallback: XIdentityDisplay | undefined,
): XIdentityDisplay | undefined {
  if (!primary && !fallback) return undefined
  return compactXIdentityDisplay({
    twitterId: primary?.twitterId || fallback?.twitterId,
    displayName: primary?.displayName || fallback?.displayName,
    handle: primary?.handle || fallback?.handle,
    iconPath: primary?.iconPath || fallback?.iconPath,
    verifiedType: primary?.verifiedType || fallback?.verifiedType,
    affiliationBadgePath:
      primary?.affiliationBadgePath || fallback?.affiliationBadgePath,
    affiliationLabel: primary?.affiliationLabel || fallback?.affiliationLabel,
    nostrConfirmed: primary?.nostrConfirmed || fallback?.nostrConfirmed,
    ...(primary?.identityLink
      ? {
          identityLink: primary.identityLink,
          identityLinkAt: primary.identityLinkAt,
        }
      : {
          identityLink: fallback?.identityLink,
          identityLinkAt: fallback?.identityLinkAt,
        }),
  })
}

/** Overlay live signed-in chrome onto a durable row without persisting. */
export function overlayLiveXChromeOnIdentity(
  identity: AvatarRecord,
  live: XIdentityLiveChrome | undefined,
): AvatarRecord {
  if (!live?.twitterId || live.twitterId !== identity.twitterId) {
    return identity
  }
  const handle = identity.handle || live.handle || identity.handle
  return {
    ...identity,
    handle,
    ...(identity.displayName || live.displayName
      ? { displayName: identity.displayName || live.displayName }
      : {}),
    ...(identity.iconPath || live.iconPath
      ? { iconPath: identity.iconPath || live.iconPath }
      : {}),
  }
}
