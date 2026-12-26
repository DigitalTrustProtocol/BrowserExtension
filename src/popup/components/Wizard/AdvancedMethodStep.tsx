import React from 'react';
import { t } from '@lib/i18n.js';
import { IconPlus, IconEye } from '@assets';
import styles from './WizardOverlay.module.css';

const METHOD_ICONS: Record<string, React.ReactNode> = {
  create: <IconPlus />,
  npub: <IconEye />,
};

interface Method {
  id: string;
  label: string;
  desc: string;
  icon: React.ReactNode;
}

interface AdvancedMethodStepProps {
  onSelect: (id: string) => void;
  hasGeneratedAccount?: boolean;
}

/** Separate pane listing Advanced Nostr setup methods (create / watch).
 * The remote signer step stays out until it can sign trust statements. */
export default function AdvancedMethodStep({
  onSelect,
  hasGeneratedAccount,
}: AdvancedMethodStepProps) {
  const methods: Method[] = [
    {
      id: 'create',
      label: hasGeneratedAccount ? t('wizard.createSubAccount') : t('wizard.createNew'),
      desc: hasGeneratedAccount ? t('wizard.createSubAccountDesc') : t('wizard.createNewDesc'),
      icon: METHOD_ICONS.create,
    },
    {
      id: 'npub',
      label: t('wizard.watchOnly'),
      desc: t('wizard.watchOnlyDesc'),
      icon: METHOD_ICONS.npub,
    },
  ];

  return (
    <div className={`${styles.step} ${styles.methodStep}`}>
      <h2 className={styles.stepTitle}>{t('wizard.advancedSetup')}</h2>
      <p className={styles.stepDesc}>{t('wizard.showAdvancedSetupDesc')}</p>

      <div className={styles.methodGrid}>
        {methods.map((m) => (
          <button
            key={m.id}
            className={styles.methodCard}
            type="button"
            onClick={() => onSelect(m.id)}
          >
            <div className={styles.methodIcon}>{m.icon}</div>
            <div className={styles.methodInfo}>
              <strong>{m.label}</strong>
              <span>{m.desc}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
