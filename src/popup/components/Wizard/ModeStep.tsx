import { useState } from 'react'
import { t } from '@lib/i18n.js'
import { IconGlobe, IconLayers } from '@assets'
import DemoSeeding from '../Home/DemoSeeding'
import { setAppMode } from '../../app-mode'
import styles from './WizardOverlay.module.css'

type Choice = 'production' | 'demo'

/** Real people, or made-up data to play with. */
export default function ModeStep({
  onNext,
}: {
  onNext: (choice: 'LIVE' | 'DEMO') => void
}) {
  const [busy, setBusy] = useState<Choice | null>(null)
  const [error, setError] = useState('')

  const choose = async (mode: Choice): Promise<void> => {
    setBusy(mode)
    setError('')
    try {
      await setAppMode(mode)
      onNext(mode === 'demo' ? 'DEMO' : 'LIVE')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common.error'))
      setBusy(null)
    }
  }

  if (busy === 'demo') return <DemoSeeding />

  return (
    <div className={`${styles.step} ${styles.methodStep}`}>
      <h2 className={styles.stepTitle}>{t('wizard.modeQuestion')}</h2>
      <p className={styles.stepDesc}>{t('wizard.modeHint')}</p>
      <div className={styles.methodGrid}>
        <button
          type="button"
          className={`${styles.methodCard} ${styles.methodPrimary}`}
          disabled={busy !== null}
          onClick={() => void choose('production')}
        >
          <div className={styles.methodIcon}>
            <IconGlobe />
          </div>
          <div className={styles.methodInfo}>
            <strong>{t('panel.modeLive')}</strong>
            <span>{t('wizard.modeLiveDesc')}</span>
          </div>
        </button>
        <button
          type="button"
          className={styles.methodCard}
          disabled={busy !== null}
          onClick={() => void choose('demo')}
        >
          <div className={styles.methodIcon}>
            <IconLayers />
          </div>
          <div className={styles.methodInfo}>
            <strong>{t('panel.modeDemo')}</strong>
            <span>{t('wizard.modeDemoDesc')}</span>
          </div>
        </button>
      </div>
      {error ? (
        <div className={styles.error} role="alert">
          {error}
        </div>
      ) : null}
    </div>
  )
}
