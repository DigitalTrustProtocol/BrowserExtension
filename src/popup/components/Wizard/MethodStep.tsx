import { t } from '@lib/i18n.js';
import { IconDownload, IconKey, IconLock, IconSettings, IconUser } from '@assets';
import styles from './WizardOverlay.module.css';

interface MethodStepProps {
  onSelect: (id: string) => void;
  /** When true (add-account flow), Easy create is hidden. */
  hasAccounts?: boolean;
  /** When true (start screen, "I already have a key"), Easy create is hidden. */
  haveKey?: boolean;
}

export default function MethodStep({ onSelect, hasAccounts, haveKey }: MethodStepProps) {
  return (
    <div className={`${styles.step} ${styles.methodStep}`}>
      <h2 className={styles.stepTitle}>
        {hasAccounts
          ? t('wizard.addAccount')
          : haveKey
            ? t('start.haveKey')
            : t('wizard.chooseSetup')}
      </h2>

      <div className={styles.methodGrid}>
        {!hasAccounts && !haveKey && (
          <>
            <button
              className={`${styles.methodCard} ${styles.methodPrimary}`}
              onClick={() => onSelect('easy')}
              type="button"
            >
              <div className={styles.methodIcon}>
                <IconUser />
              </div>
              <div className={styles.methodInfo}>
                <strong>{t('wizard.useBrowserAccount')}</strong>
                <span>{t('wizard.useBrowserAccountDesc')}</span>
              </div>
            </button>
            <p className={styles.methodHint}>{t('wizard.easySyncHint')}</p>
          </>
        )}

        <button
          className={styles.methodCard}
          type="button"
          onClick={() => onSelect('recoveryFile')}
        >
          <div className={styles.methodIcon}>
            <IconDownload />
          </div>
          <div className={styles.methodInfo}>
            <strong>{t('recovery.have')}</strong>
            <span>{t('recovery.haveDesc')}</span>
          </div>
        </button>

        <button
          className={styles.methodCard}
          type="button"
          onClick={() => onSelect('import')}
        >
          <div className={styles.methodIcon}>
            <IconKey />
          </div>
          <div className={styles.methodInfo}>
            <strong>{t('wizard.importKeyBackup')}</strong>
            <span>{t('wizard.importKeyBackupDesc')}</span>
          </div>
        </button>

        <div className={styles.methodDivider}>
          <div className={styles.methodDividerLine} />
          <span className={styles.methodDividerText}>{t('common.or')}</span>
          <div className={styles.methodDividerLine} />
        </div>

        <button
          className={styles.methodCard}
          type="button"
          onClick={() => onSelect('credential')}
        >
          <div className={styles.methodIcon}>
            <IconLock />
          </div>
          <div className={styles.methodInfo}>
            <strong>{t('wizard.credentialMethod')}</strong>
            <span>{t('wizard.credentialMethodDesc')}</span>
          </div>
        </button>

        <div className={styles.methodDivider}>
          <div className={styles.methodDividerLine} />
          <span className={styles.methodDividerText}>{t('common.or')}</span>
          <div className={styles.methodDividerLine} />
        </div>

        <button
          className={styles.methodCard}
          type="button"
          onClick={() => onSelect('advanced')}
        >
          <div className={styles.methodIcon}>
            <IconSettings />
          </div>
          <div className={styles.methodInfo}>
            <strong>{t('wizard.showAdvancedSetup')}</strong>
            <span>{t('wizard.showAdvancedSetupDesc')}</span>
          </div>
        </button>
      </div>
    </div>
  );
}
