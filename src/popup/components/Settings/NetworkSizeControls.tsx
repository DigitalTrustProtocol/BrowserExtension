import { useCallback, useEffect, useState } from 'react'
import { t } from '@lib/i18n.js'
import Input from '@components/Input/Input'
import { SectionLabel } from '@components/SectionLabel/SectionLabel'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
} from '../../../shared/contracts'
import {
  NETWORK_CLAIMS_MAX,
  NETWORK_CLAIMS_MIN,
  NETWORK_PEOPLE_MAX,
  NETWORK_PEOPLE_MIN,
  type NetworkSizeState,
} from '../../../shared/network-size'
import styles from './Settings.module.css'

/** While a sync runs the numbers grow. */
const REFRESH_MS = 5_000

async function request(message: ExtensionRequest): Promise<NetworkSizeState> {
  const response = (await chrome.runtime.sendMessage(
    message,
  )) as ExtensionResponse<NetworkSizeState>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

function resultText(size: NetworkSizeState): string {
  const numbers = {
    people: size.people.toLocaleString(),
    claims: size.claims.toLocaleString(),
  }
  if (!size.limitedBy) {
    return t('settings.dataSync.networkSize.all', numbers)
  }
  return t(
    size.limitedBy === 'people'
      ? 'settings.dataSync.networkSize.limitedByPeople'
      : 'settings.dataSync.networkSize.limitedByClaims',
    { ...numbers, found: size.peopleFound.toLocaleString() },
  )
}

/** How much of the network to keep, and how much of it there is now. */
export default function NetworkSizeControls({
  syncing,
  syncState,
  onSyncStarted,
}: {
  syncing: boolean
  syncState: string
  onSyncStarted: () => void
}) {
  const [size, setSize] = useState<NetworkSizeState>()
  const [draft, setDraft] = useState({ maxPeople: '', maxClaims: '' })
  const [error, setError] = useState('')

  const show = useCallback((next: NetworkSizeState) => {
    setSize(next)
    setDraft({
      maxPeople: String(next.maxPeople),
      maxClaims: String(next.maxClaims),
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    void request({ type: 'GET_NETWORK_SIZE', version: BACKGROUND_API_VERSION })
      .then((next) => {
        if (!cancelled) show(next)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [show])

  // Only the counts: the user may be typing a number.
  useEffect(() => {
    let cancelled = false
    const refresh = () => {
      void request({ type: 'GET_NETWORK_SIZE', version: BACKGROUND_API_VERSION })
        .then((next) => {
          if (!cancelled) setSize(next)
        })
        .catch(() => undefined)
    }
    refresh()
    const timer = syncing ? setInterval(refresh, REFRESH_MS) : undefined
    return () => {
      cancelled = true
      if (timer !== undefined) clearInterval(timer)
    }
  }, [syncing, syncState])

  const commit = () => {
    if (!size) return
    const next = {
      maxPeople: Number(draft.maxPeople) || size.maxPeople,
      maxClaims: Number(draft.maxClaims) || size.maxClaims,
    }
    setError('')
    if (next.maxPeople === size.maxPeople && next.maxClaims === size.maxClaims) {
      show(size)
      return
    }
    void request({
      type: 'SET_NETWORK_SIZE',
      version: BACKGROUND_API_VERSION,
      size: next,
    })
      .then((saved) => {
        show(saved)
        onSyncStarted()
      })
      .catch((caught: unknown) => {
        show(size)
        setError(caught instanceof Error ? caught.message : String(caught))
      })
  }

  const field = (
    name: 'maxPeople' | 'maxClaims',
    label: string,
    min: number,
    max: number,
  ) => (
    <Input
      type="number"
      small
      min={min}
      max={max}
      label={label}
      aria-label={label}
      value={draft[name]}
      onChange={(event) =>
        setDraft((current) => ({ ...current, [name]: event.target.value }))
      }
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )

  return (
    <div className={styles.group}>
      <SectionLabel>{t('settings.dataSync.networkSize')}</SectionLabel>
      <p className={styles.hint}>{t('settings.dataSync.networkSizeDesc')}</p>
      <div className={styles.retentionGrid}>
        {field(
          'maxPeople',
          t('settings.dataSync.networkSize.people'),
          NETWORK_PEOPLE_MIN,
          NETWORK_PEOPLE_MAX,
        )}
        {field(
          'maxClaims',
          t('settings.dataSync.networkSize.claims'),
          NETWORK_CLAIMS_MIN,
          NETWORK_CLAIMS_MAX,
        )}
      </div>
      {size && size.people > 0 ? (
        <p className={styles.hint} role="status">
          {resultText(size)}
        </p>
      ) : null}
      {error ? (
        <p className={styles.hint} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
