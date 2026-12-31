import React, { useRef } from 'react';
import { t } from '@lib/i18n.js';
import { IconChevronLeft, IconClose } from '@assets';
import { useScrollOverflow } from '@shared/hooks/useScrollOverflow.ts';
import LangStep from './LangStep';
import MethodStep from './MethodStep';
import AdvancedMethodStep from './AdvancedMethodStep';
import ImportStep from './ImportStep';
import NpubStep from './NpubStep';
import Nip46Step from './Nip46Step';
import CreateStep from './CreateStep';
import EasyStep from './EasyStep';
import EasyRestoreStep from './EasyRestoreStep';
import CredentialLoginStep from './CredentialLoginStep';
import RecoveryFileStep from './RecoveryFileStep';
import SubAccountStep from './SubAccountStep';
import VerifyStep from './VerifyStep';
import PasswordStep from './PasswordStep';
import BackupStep from './BackupStep';
import PermissionCopyStep from './PermissionCopyStep';
import ModeStep from './ModeStep';
import StarterStep from './StarterStep';
import DoneStep from './DoneStep';
import { LIVE_BUILD } from '@shared/build.ts';
import type { WizardContext } from '@shared/wizardMachine.ts';
import styles from './WizardSteps.module.css';

interface WizardFlow {
  step: string;
  context: WizardContext;
  account: unknown;
  mnemonic: string | null;
  upgradeId: string | null;
  send: (type: string, payload?: Record<string, unknown>) => void;
  goBack: () => void;
  showBack: boolean;
  reset: () => void;
}

interface StepConfig {
  noHeader?: boolean;
  title?: string;
  content: React.ReactNode;
}

function buildSteps(
  flow: WizardFlow,
  onLangSelect: ((code: string) => void) | null,
  onDone: () => void,
  { hasAccounts, hasGeneratedAccount, onBeforeTrust, onStartersDone }: Pick<WizardStepsProps, 'hasAccounts' | 'hasGeneratedAccount' | 'onBeforeTrust' | 'onStartersDone'>,
): Record<string, StepConfig> {
  return {
    lang: {
      noHeader: true,
      content: onLangSelect ? <LangStep onSelect={onLangSelect} /> : null,
    },
    method: {
      title: hasAccounts ? t('wizard.addAccount') : t('wizard.getStarted'),
      content: (
        <MethodStep
          onSelect={(m: string) => flow.send('SELECT', { method: m })}
          hasAccounts={hasAccounts}
          haveKey={flow.context.haveKey}
        />
      ),
    },
    advanced: {
      title: t('wizard.advancedSetup'),
      content: (
        <AdvancedMethodStep
          onSelect={(m: string) => flow.send('SELECT', { method: m })}
          hasGeneratedAccount={hasGeneratedAccount}
        />
      ),
    },
    easy: {
      title: t('wizard.useBrowserAccount'),
      content: (
        <EasyStep
          onCreated={(acct) => flow.send('CREATED', { account: acct })}
          onNeedRestore={(hint) =>
            flow.send('NEED_RESTORE', {
              account: { pubkey: hint.pubkeyHint, name: hint.accountName, type: 'generated' },
            })
          }
        />
      ),
    },
    easyRestore: {
      title: t('wizard.easyRestoreTitle'),
      content: (
        <EasyRestoreStep
          pubkeyHint={(flow.account as { pubkey?: string } | null)?.pubkey || ''}
          accountName={(flow.account as { name?: string } | null)?.name}
          onRestored={(acct) => flow.send('RESTORED', { account: acct })}
        />
      ),
    },
    recoveryFile: {
      title: t('recovery.title'),
      content: (
        <RecoveryFileStep
          onRestored={(acct) => flow.send('RESTORED', { account: acct })}
        />
      ),
    },
    credential: {
      title: t('wizard.credentialMethod'),
      content: (
        <CredentialLoginStep
          onSuccess={(acct) => flow.send('CREATED', { account: acct })}
        />
      ),
    },
    import: {
      title: t('wizard.importKey'),
      content: <ImportStep onNext={(acct: any, upId: string | null) => flow.send('IMPORTED', { account: acct, upgradeId: upId })} hasGeneratedAccount={hasGeneratedAccount} />,
    },
    npub: {
      title: t('wizard.watchOnly'),
      content: <NpubStep onNext={(acct: any) => flow.send('DONE', { account: acct })} />,
    },
    ...(LIVE_BUILD ? {} : {
      nip46: {
        title: t('wizard.nostrConnect'),
        content: <Nip46Step onNext={(acct: any) => flow.send('DONE', { account: acct })} />,
      },
    }),
    create: {
      title: t('wizard.createIdentity'),
      content: <CreateStep onNext={(acct: any, seed: string) => flow.send('CREATED', { account: acct, mnemonic: seed })} />,
    },
    subaccount: {
      title: t('wizard.subAccountTitle'),
      content: <SubAccountStep onNext={(acct: any) => flow.send('CREATED', { account: acct })} />,
    },
    backup: {
      title: t('wizard.backUpKeys'),
      content: <BackupStep mnemonic={flow.mnemonic} onNext={() => flow.send('DONE')} />,
    },
    verify: {
      title: t('wizard.verifyBackup'),
      content: <VerifyStep mnemonic={flow.mnemonic} onVerified={() => flow.send('VERIFIED')} />,
    },
    password: {
      title: t('wizard.setPassword'),
      content: (
        <PasswordStep
          account={flow.account}
          upgradeId={flow.upgradeId}
          onNext={(upgraded: boolean) => flow.send('SET', { upgraded })}
        />
      ),
    },
    permCopy: {
      title: t('wizard.copyPermissions'),
      content: <PermissionCopyStep account={flow.account as any} onNext={() => flow.send('DONE')} />,
    },
    mode: {
      title: t('wizard.getStarted'),
      content: <ModeStep onNext={(choice) => flow.send(choice)} />,
    },
    starter: {
      title: t('wizard.getStarted'),
      content: <StarterStep onBeforeTrust={onBeforeTrust} onNext={onStartersDone} />,
    },
    done: {
      title: t('wizard.allSet'),
      content: <DoneStep account={flow.account as any} onDone={onDone} />,
    },
  };
}

interface WizardStepsProps {
  flow: WizardFlow;
  onClose: (() => void) | null;
  onDone: () => void;
  onLangSelect: (code: string) => void;
  hasAccounts?: boolean;
  hasGeneratedAccount?: boolean;
  onBeforeTrust?: () => Promise<void>;
  onStartersDone: () => void;
}

export default function WizardSteps({ flow, onClose, onDone, onLangSelect, hasAccounts, hasGeneratedAccount, onBeforeTrust, onStartersDone }: WizardStepsProps) {
  const STEPS = buildSteps(flow, onLangSelect, onDone, { hasAccounts, hasGeneratedAccount, onBeforeTrust, onStartersDone });
  const active = STEPS[flow.step];
  const bodyRef = useRef<HTMLDivElement>(null);
  const overflows = useScrollOverflow(bodyRef, flow.step);
  if (!active?.content) return null;

  // When user has accounts, back on the method step should close the wizard
  const showBack = flow.showBack || (flow.step === 'method' && !!hasAccounts);
  const handleBack = (flow.step === 'method' && hasAccounts) ? onClose : flow.goBack;

  return (
    <>
      {!active.noHeader && (
        <div className={styles.header}>
          {showBack ? (
            <button className={styles.backBtn} onClick={handleBack!}>
              <IconChevronLeft />
            </button>
          ) : (
            <div className={styles.placeholder} />
          )}
          <span className={styles.title}>{active.title}</span>
          {onClose ? (
            <button className={styles.closeBtn} onClick={onClose}>
              <IconClose />
            </button>
          ) : (
            <div className={styles.placeholder} />
          )}
        </div>
      )}
      <div
        ref={bodyRef}
        className={styles.body}
        {...(overflows ? { 'data-wizard-overflow': 'true' } : {})}
      >
        {active.content}
      </div>
    </>
  );
}
