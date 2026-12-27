import { t } from '@lib/i18n.js'
import styles from './AttentionXPanel.module.css'

/** Shown while the demo data is built, which can take some seconds. */
export default function DemoSeeding() {
  return (
    <div className={styles.seedingStatus} role="status" aria-live="polite">
      <div className={styles.spinner} aria-hidden="true" />
      <p className={styles.seedingText}>{t('justWorks.seeding')}</p>
      <p className={styles.hint}>{t('panel.seedingHint')}</p>
    </div>
  )
}
