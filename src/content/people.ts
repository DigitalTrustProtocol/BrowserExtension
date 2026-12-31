import type { SerializableTrustSubject, XIdentityDisplay } from '../shared/contracts'
import { BACKGROUND_API_VERSION } from '../shared/contracts'
import { truncateNpub } from '../shared/format/text'
import { isTwitterNumericId } from '../shared/x-identity'
import { buildXProfileIconUrl } from '../shared/x-profile-display'
import { sendMessage } from './trust-store'

const MAX_NAME_LENGTH = 80

/** Someone who said something, as a small card on X shows them. */
export interface Person {
  name: string
  /** Only from X. A picture of a Nostr profile can be on any server. */
  photo?: string
  /** An X user stands in for the key. Otherwise it is a Nostr user. */
  isX: boolean
  /** What the panel opens for this person: the X user, or else the key. */
  subject: SerializableTrustSubject
}

function firstText(...values: unknown[]): string | undefined {
  for (const value of values) {
    const text = typeof value === 'string' ? value.trim() : ''
    if (text) return [...text].slice(0, MAX_NAME_LENGTH).join('')
  }
  return undefined
}

/**
 * Names and photos for these keys, X user first. With `storedOnly` nothing is asked from
 * a relay, and a name that is not stored stays an npub. That is for a card that opens
 * while the user only reads. After a click the user's own setting decides, as in the panel.
 */
export async function loadPeople(
  pubkeys: readonly string[],
  storedOnly: boolean,
): Promise<Map<string, Person>> {
  const people = new Map<string, Person>()
  if (pubkeys.length === 0) return people
  const xUsers = await sendMessage<Record<string, XIdentityDisplay>>({
    type: 'GET_X_IDENTITY_DISPLAYS_FOR_PUBKEYS',
    version: BACKGROUND_API_VERSION,
    pubkeys: [...pubkeys],
  }).catch((): Record<string, XIdentityDisplay> => ({}))
  const others: string[] = []
  for (const pubkey of pubkeys) {
    const xUser = xUsers[pubkey]
    const name = firstText(xUser?.displayName, xUser?.handle && `@${xUser.handle}`)
    if (!xUser || !name) {
      others.push(pubkey)
      continue
    }
    people.set(pubkey, {
      name,
      isX: true,
      subject:
        xUser.twitterId && isTwitterNumericId(xUser.twitterId)
          ? { type: 'i', value: `user:id:${xUser.twitterId}` }
          : { type: 'p', value: pubkey },
      ...(xUser.iconPath
        ? { photo: buildXProfileIconUrl(xUser.iconPath, 'normal') }
        : {}),
    })
  }
  if (others.length === 0) return people
  const profiles = await sendMessage<Record<string, Record<string, unknown> | null>>({
    type: 'GET_KIND0_PROFILES',
    version: BACKGROUND_API_VERSION,
    pubkeys: others,
    ...(storedOnly ? { storedOnly } : {}),
  }).catch((): Record<string, Record<string, unknown> | null> => ({}))
  for (const pubkey of others) {
    const profile = profiles[pubkey]
    people.set(pubkey, {
      name: firstText(profile?.display_name, profile?.name) ?? truncateNpub(pubkey),
      isX: false,
      subject: { type: 'p', value: pubkey },
    })
  }
  return people
}
