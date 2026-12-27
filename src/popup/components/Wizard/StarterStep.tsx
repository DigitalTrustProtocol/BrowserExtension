import { useState } from 'react'
import { t } from '@lib/i18n.js'
import Button from '@components/Button/Button'
import {
  STARTER_ACCOUNTS,
  type StarterAccount,
} from '../../../shared/starter-accounts'
import StarterList, { trustStarter } from './StarterList'
import styles from './WizardOverlay.module.css'

/** Whom a new user starts out trusting. Ticked from the start, and theirs to change. */
export default function StarterStep({
  accounts = STARTER_ACCOUNTS,
  onBeforeTrust,
  onNext,
}: {
  accounts?: readonly StarterAccount[]
  /** Leaves Demo when the wizard was opened from there. */
  onBeforeTrust?: () => Promise<void>
  onNext: () => void
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(accounts.map((row) => row.twitterId)),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const trust = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await onBeforeTrust?.()
      for (const row of accounts) {
        if (ticked.has(row.twitterId)) await trustStarter(row)
      }
      onNext()
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : t('common.error')
      setError(`${t('wizard.starterFailed')} ${reason}`)
      setBusy(false)
    }
  }

  return (
    <div className={styles.step}>
      <h2 className={styles.stepTitle}>{t('wizard.starterQuestion')}</h2>
      <p className={styles.stepDesc}>{t('wizard.starterDesc')}</p>
      <StarterList
        accounts={accounts}
        ticked={ticked}
        disabled={busy}
        onTick={({ twitterId }, on) =>
          setTicked((current) => {
            const changed = new Set(current)
            if (on) changed.add(twitterId)
            else changed.delete(twitterId)
            return changed
          })
        }
      />
      <p className={styles.stepDesc}>{t('wizard.starterPublic')}</p>
      {error ? (
        <div className={styles.error} role="alert">
          {error}
        </div>
      ) : null}
      <div className={styles.stepActions}>
        <Button
          type="button"
          disabled={busy || ticked.size === 0}
          onClick={() => void trust()}
        >
          {t('wizard.starterTrust')}
        </Button>
      </div>
      <div className={styles.starterSkip}>
        <button type="button" disabled={busy} onClick={onNext}>
          {t('wizard.starterSkip')}
        </button>
        <span>{t('wizard.starterLater')}</span>
      </div>
    </div>
  )
}
