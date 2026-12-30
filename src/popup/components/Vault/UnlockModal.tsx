import React, { useState, useEffect, useCallback, ChangeEvent, KeyboardEvent } from 'react';
import { rpc } from '@shared/rpc.js';
import { t } from '@lib/i18n.js';
import { useAccount } from '../../context/AccountContext';
import { usePanelSession } from '../../context/PanelSessionContext';
import { useVault } from '../../context/VaultContext';
import useVaultUnlock from '@shared/hooks/useVaultUnlock.js';
import { useAnimatedVisible } from '@shared/hooks/useAnimatedVisible.js';
import Avatar from '@components/Avatar/Avatar';
import Button from '@components/Button/Button';
import styles from './UnlockModal.module.css';

interface UnlockModalProps {
  visible: boolean;
  fullScreen?: boolean;
}

export default function UnlockModal({ visible, fullScreen }: UnlockModalProps) {
  const { displayName, avatarUrl, initial } = useAccount();
  const vault = useVault();
  const vaultState = usePanelSession().snapshot?.vault;
  // The vault context starts empty. An empty password counts as a wrong one.
  const neverLock = vaultState !== undefined && vaultState.kind !== 'absent' && vaultState.neverLock;
  const [confirmReset, setConfirmReset] = useState<boolean>(false);

  const handleSuccess = useCallback(() => {
    vault.checkState();
  }, [vault]);

  const { password, setPassword, error, lockedUntil, inputRef, unlock, reset, focus } =
    useVaultUnlock({
      onSuccess: handleSuccess,
      messages: {
        wrongPassword: t('key.wrongPassword'),
        unlockFailed: t('key.failedUnlock'),
        lockedOut: t('unlock.lockedOut'),
      },
    });

  const isLockedOut = lockedUntil > Date.now();

  // Auto-unlock for "Never" mode vaults (encrypted with empty password)
  useEffect(() => {
    if (visible && neverLock && vault.locked) {
      rpc<boolean>('vault_unlock', { password: '' }).then((ok) => {
        if (ok) handleSuccess();
      }).catch(() => {});
    }
  }, [visible, neverLock, vault.locked, handleSuccess]);

  const { shouldRender, animating } = useAnimatedVisible(visible);

  useEffect(() => {
    if (visible) {
      reset();
      focus();
      setConfirmReset(false);
    }
  }, [visible, reset, focus]);

  const handleDestroyVault = async () => {
    await rpc('vault_destroy');
    vault.checkState();
    window.location.reload();
  };

  if (!shouldRender) return null;

  return (
    <div className={`${styles.overlay} ${fullScreen ? styles.fullScreen : ''} ${animating ? styles.exiting : ''}`}>
      <div className={`${styles.card} ${fullScreen ? styles.cardFullScreen : ''} ${animating ? styles.cardExiting : ''}`}>
        <div className={styles.account}>
          <Avatar
            src={avatarUrl}
            fallback={initial}
            imgClassName={styles.avatar}
            fallbackClassName={styles.avatarFallback}
          />
          <div className={styles.name}>{displayName}</div>
        </div>
        <div className={styles.count}>{t('unlock.vaultLocked')}</div>
        <input
          ref={inputRef}
          type="password"
          className={styles.input}
          placeholder={t('unlock.enterPassword')}
          value={password}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && !isLockedOut && unlock()}
          autoComplete="off"
          disabled={isLockedOut}
        />
        {error && <div className={styles.error}>{error}</div>}
        <div className={styles.actions}>
          <Button small onClick={unlock} disabled={isLockedOut}>{t('common.unlock')}</Button>
        </div>
        {fullScreen && !confirmReset && (
          <button className={styles.resetLink} onClick={() => setConfirmReset(true)}>
            {t('unlock.forgotPassword')}
          </button>
        )}
        {fullScreen && confirmReset && (
          <div className={styles.resetConfirm}>
            <p className={styles.resetWarning}>{t('unlock.resetWarning')}</p>
            <div className={styles.resetActions}>
              <Button variant="secondary" small onClick={() => setConfirmReset(false)}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" small onClick={handleDestroyVault}>
                {t('unlock.resetVault')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
