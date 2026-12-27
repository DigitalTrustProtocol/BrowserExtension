import { useEffect, useState } from 'react'
import { pubkeyFromNpub } from '../../../identity/x-identity-row'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
  type XIdentityDisplay,
} from '../../../shared/contracts'
import type { StarterAccount } from '../../../shared/starter-accounts'
import { canonicalTwitterAccountSubject } from '../../../shared/x-identity'
import { IdentityFace } from '../Home/PanelKind'
import styles from './WizardOverlay.module.css'

/** Their key when it is known, because sync follows keys. Else the X account. */
export function starterSubject(row: StarterAccount): SerializableTrustSubject {
  const pubkey = row.npub ? pubkeyFromNpub(row.npub) : undefined
  return pubkey
    ? { type: 'p', value: pubkey }
    : { type: 'i', value: canonicalTwitterAccountSubject(row.twitterId) }
}

export async function starterRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

export async function trustStarter(row: StarterAccount): Promise<void> {
  await starterRequest({
    type: 'PUBLISH_TRUST_STATEMENT',
    version: BACKGROUND_API_VERSION,
    subject: starterSubject(row),
    value: '1',
  })
}

/** The people Attention suggests, each with a tick. `ticked` holds X IDs. */
export default function StarterList({
  accounts,
  ticked,
  disabled,
  onTick,
}: {
  accounts: readonly StarterAccount[]
  ticked: ReadonlySet<string>
  disabled: boolean
  onTick: (row: StarterAccount, on: boolean) => void
}) {
  const [seen, setSeen] = useState<Record<string, XIdentityDisplay>>({})
  useEffect(() => {
    if (accounts.length === 0) return
    let cancelled = false
    void starterRequest<Record<string, XIdentityDisplay>>({
      type: 'GET_X_IDENTITY_DISPLAYS',
      version: BACKGROUND_API_VERSION,
      twitterIds: accounts.map((row) => row.twitterId),
    })
      .then((loaded) => {
        if (!cancelled) setSeen(loaded)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [accounts])

  return (
    <ul className={styles.starterList}>
      {accounts.map((row) => (
        <li key={row.twitterId}>
          <label className={styles.starterRow}>
            <input
              type="checkbox"
              checked={ticked.has(row.twitterId)}
              disabled={disabled}
              onChange={(event) => onTick(row, event.target.checked)}
            />
            <IdentityFace
              network="x"
              src={seen[row.twitterId]?.iconPath ?? row.picture}
              name={row.name}
            />
            <span className={styles.starterName}>
              <strong>{row.name}</strong>
              <span>@{row.handle}</span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  )
}
