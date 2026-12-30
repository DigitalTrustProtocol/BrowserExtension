import { useState } from 'react';
import { t } from '@lib/i18n.js';
import type { AccountType } from '../../../vault/types';
import Button from '@components/Button/Button';
import RecoveryFileSave, { useUnsavedKey } from '../Vault/RecoveryFileSave';
import styles from './WizardOverlay.module.css';
import { accountTypeLabelKey } from './account-type-label';

interface DoneAccount {
  name?: string;
  type: AccountType;
  pubkey?: string;
}

interface DoneStepProps {
  account: DoneAccount | null;
  onDone: () => void;
}

export default function DoneStep({ account, onDone }: DoneStepProps) {
  const unsaved = useUnsavedKey(account ? [account] : []);
  // It stays after saving, to say where the file is.
  const [offerFile, setOfferFile] = useState(unsaved);
  if (unsaved && !offerFile) setOfferFile(true);
  return (
    <div className={styles.step}>
      <h2 className={styles.stepTitle}>{t('wizard.yourAllSet')}</h2>
      <p className={styles.stepDesc}>
        {t('wizard.identityReady')}
      </p>

      {account && (
        <div className={styles.summaryCard}>
          {account.name && (
            <div className={styles.summaryField}>
              <label>{t('wizard.nameLabel')}</label>
              <span>{account.name}</span>
            </div>
          )}
          <div className={styles.summaryField}>
            <label>{t('wizard.typeLabel')}</label>
            <span>{t(accountTypeLabelKey(account.type))}</span>
          </div>
          <div className={styles.summaryField}>
            <label>{t('wizard.publicKeyLabel')}</label>
            <span>{account.pubkey?.slice(0, 12)}...{account.pubkey?.slice(-12)}</span>
          </div>
        </div>
      )}

      {unsaved && <p className={styles.stepDesc}>{t('recovery.saveDesc')}</p>}
      {offerFile && <RecoveryFileSave />}

      <div className={styles.stepActions}>
        <Button variant={unsaved ? 'secondary' : undefined} onClick={onDone}>
          {unsaved ? t('recovery.later') : t('wizard.getStarted')}
        </Button>
      </div>
    </div>
  );
}
