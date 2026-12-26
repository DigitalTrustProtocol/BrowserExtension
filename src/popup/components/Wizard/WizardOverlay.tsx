import React, { useState, useEffect, useLayoutEffect } from 'react';
import { isLanguageChosen } from '@lib/i18n.js';
import { rpc } from '@shared/rpc.ts';
import OverlayPanel from '@components/OverlayPanel/OverlayPanel';
import TopoBg from '@components/TopoBg/TopoBg';
import useWizardFlow from '@shared/hooks/useWizardFlow';
import type { WizardStart } from '@shared/wizardMachine.ts';
import { useAnimatedVisible } from '@shared/hooks/useAnimatedVisible.ts';
import WizardSteps from './WizardSteps';
import styles from './WizardOverlay.module.css';

interface WizardOverlayProps {
  visible: boolean;
  canClose: boolean;
  hasAccounts?: boolean;
  /** Set when the start screen opened the wizard. */
  start?: WizardStart | null;
  onClose?: () => void;
  onComplete?: (account: unknown) => void;
}

/** Start screen, Add account, and firstRun fallback. JustWorks does not mount this. */
export default function WizardOverlay({
  visible,
  canClose,
  hasAccounts = false,
  start = null,
  onClose,
  onComplete,
}: WizardOverlayProps) {
  const [hasGeneratedAccount, setHasGeneratedAccount] = useState(false);

  useEffect(() => {
    if (visible) {
      rpc<{ hasSeed: boolean }>('onboarding_checkExistingSeed')
        .then(r => setHasGeneratedAccount(!!r?.hasSeed))
        .catch(() => setHasGeneratedAccount(false));
    }
  }, [visible]);

  const flow = useWizardFlow({
    initialStep: 'lang',
    skipLang: isLanguageChosen(),
    hasAccounts,
    hasGeneratedAccount,
    persist: true,
  });

  const { loading, send } = flow;
  // Before paint, so the step from an earlier visit never shows.
  useLayoutEffect(() => {
    if (visible && start && !loading) send('START', { start });
  }, [visible, start, loading, send]);

  const { shouldRender, animating } = useAnimatedVisible(visible);

  const handleClose = () => { flow.reset(); onClose?.(); };
  const handleDone = () => { const acct = flow.account; flow.reset(); onComplete?.(acct); };

  if (!shouldRender) return null;

  return (
    <OverlayPanel showHeader={false} noPadding zIndex={500} animating={animating} className={styles.transparentOverlay}>
      <TopoBg className={styles.topoBgFill}>
        {flow.loading ? null : (
          <WizardSteps
            flow={flow}
            onClose={canClose ? handleClose : null}
            onDone={handleDone}
            onLangSelect={() => flow.send('NEXT')}
            hasAccounts={hasAccounts}
            hasGeneratedAccount={hasGeneratedAccount}
          />
        )}
      </TopoBg>
    </OverlayPanel>
  );
}
