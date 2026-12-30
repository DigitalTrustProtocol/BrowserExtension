import React, { useState, useEffect, useLayoutEffect } from 'react';
import { isLanguageChosen } from '@lib/i18n.js';
import { rpc } from '@shared/rpc.ts';
import OverlayPanel from '@components/OverlayPanel/OverlayPanel';
import TopoBg from '@components/TopoBg/TopoBg';
import useWizardFlow from '@shared/hooks/useWizardFlow';
import { canOfferStarters, type WizardStart } from '@shared/wizardMachine.ts';
import { useAnimatedVisible } from '@shared/hooks/useAnimatedVisible.ts';
import { setStarterPending } from '../../starter-pending';
import WizardSteps from './WizardSteps';
import styles from './WizardOverlay.module.css';

interface WizardOverlayProps {
  visible: boolean;
  canClose: boolean;
  hasAccounts?: boolean;
  /** Set when the panel opened the wizard on a certain step. */
  start?: WizardStart | null;
  /** Ask for Live or Demo after a first key. */
  askMode?: boolean;
  /** Ask a new user whom to trust first. */
  offerStarters?: boolean;
  /** Runs before the first trust is published. */
  onBeforeTrust?: () => Promise<void>;
  onClose?: () => void;
  onComplete?: (account: unknown) => void;
}

/** Start screen, Add account, and firstRun fallback. JustWorks does not mount this. */
export default function WizardOverlay({
  visible,
  canClose,
  hasAccounts = false,
  start = null,
  askMode = false,
  offerStarters = false,
  onBeforeTrust,
  onClose,
  onComplete,
}: WizardOverlayProps) {
  const [hasGeneratedAccount, setHasGeneratedAccount] = useState(false);
  // As it was when the wizard opened. The key it makes must not count.
  const [hadAccounts, setHadAccounts] = useState(hasAccounts);
  if (!visible && hadAccounts !== hasAccounts) setHadAccounts(hasAccounts);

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
    hasAccounts: hadAccounts,
    hasGeneratedAccount,
    askMode,
    offerStarters,
    persist: true,
  });

  const { loading, send } = flow;
  // Before paint, so the step from an earlier visit never shows.
  useLayoutEffect(() => {
    if (visible && start && !loading) send('START', { start });
  }, [visible, start, loading, send]);

  const { shouldRender, animating } = useAnimatedVisible(visible);

  const { step, context, account, reset } = flow;
  // Closing the panel here is not an answer, so the panel asks again later.
  const askLater = visible && offerStarters && step === 'mode' && canOfferStarters(context);
  const asking = visible && step === 'starter';
  useEffect(() => {
    if (askLater || asking) void setStarterPending(true).catch(() => undefined);
  }, [askLater, asking]);

  const finished = visible && step === 'finished';
  useEffect(() => {
    if (finished) onComplete?.(account);
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // Not before the overlay is gone, or the first step would flash past.
  useEffect(() => {
    if (!shouldRender && step === 'finished') reset();
  }, [shouldRender, step, reset]);

  const answerStarters = async (): Promise<void> => {
    await setStarterPending(false).catch(() => undefined);
    flow.send('DONE');
  };
  const handleClose = async (): Promise<void> => {
    if (step === 'starter') {
      await setStarterPending(false).catch(() => undefined);
    }
    flow.reset();
    onClose?.();
  };
  const handleDone = () => { const acct = flow.account; flow.reset(); onComplete?.(acct); };

  if (!shouldRender) return null;

  return (
    <OverlayPanel showHeader={false} noPadding zIndex={500} animating={animating} className={styles.transparentOverlay}>
      <TopoBg className={styles.topoBgFill}>
        {flow.loading ? null : (
          <WizardSteps
            flow={flow}
            // Relays wait for Live or Demo, so that question is not closed away.
            onClose={canClose && step !== 'mode' ? () => void handleClose() : null}
            onDone={handleDone}
            onLangSelect={() => flow.send('NEXT')}
            onStartersDone={() => void answerStarters()}
            hasAccounts={hadAccounts}
            hasGeneratedAccount={hasGeneratedAccount}
            onBeforeTrust={onBeforeTrust}
          />
        )}
      </TopoBg>
    </OverlayPanel>
  );
}
