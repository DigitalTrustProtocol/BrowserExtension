import { useEffect, useState } from 'react'
import { t } from '@lib/i18n.js'
import { SectionLabel } from '@components/SectionLabel/SectionLabel'
import type { TrustQueryResult } from '../../../graph/types'
import { BACKGROUND_API_VERSION } from '../../../shared/contracts'
import {
  STARTER_ACCOUNTS,
  type StarterAccount,
} from '../../../shared/starter-accounts'
import StarterList, {
  starterRequest,
  starterSubject,
  trustStarter,
} from '../Wizard/StarterList'
import styles from './Settings.module.css'

async function isTrusted(row: StarterAccount): Promise<boolean> {
  const result = await starterRequest<TrustQueryResult>({
    type: 'QUERY_TRUST',
    version: BACKGROUND_API_VERSION,
    subject: starterSubject(row),
  })
  return result.direct?.value === 1
}

/** The wizard's list again. A tick is the trust itself, so there is nothing to save. */
export default function StarterSettings({
  demo,
  accounts = STARTER_ACCOUNTS,
}: {
  demo: boolean
  accounts?: readonly StarterAccount[]
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (demo || accounts.length === 0) return
    let cancelled = false
    void Promise.all(
      accounts.map(async (row) => ((await isTrusted(row)) ? row.twitterId : '')),
    )
      .then((trusted) => {
        if (!cancelled) setTicked(new Set(trusted.filter(Boolean)))
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [demo, accounts])

  if (accounts.length === 0) return null

  const tick = async (row: StarterAccount, on: boolean): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      if (on) await trustStarter(row)
      else {
        await starterRequest({
          type: 'CANCEL_TRUST_STATEMENT',
          version: BACKGROUND_API_VERSION,
          subject: starterSubject(row),
        })
      }
      setTicked((current) => {
        const changed = new Set(current)
        if (on) changed.add(row.twitterId)
        else changed.delete(row.twitterId)
        return changed
      })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SectionLabel>{t('settings.graph.starters')}</SectionLabel>
      <p className={styles.hint}>
        {t(demo ? 'settings.graph.startersDemo' : 'settings.graph.startersHint')}
      </p>
      {demo ? null : (
        <StarterList
          accounts={accounts}
          ticked={ticked ?? new Set()}
          disabled={busy || !ticked}
          onTick={(row, on) => void tick(row, on)}
        />
      )}
      {error ? (
        <p className={styles.hint} role="alert">
          {error}
        </p>
      ) : null}
    </>
  )
}
