import { useEffect, useState } from 'react'
import { rpc } from '@shared/rpc.ts'
import browser from '@shared/browser.ts'
import { downloadFile } from '@shared/downloadFile.ts'
import { t } from '@lib/i18n.js'
import Button from '@components/Button/Button'
import Input from '@components/Input/Input'
import { hasUnsavedKey } from '../../../accounts/unsaved-key.ts'
import { BACKGROUND_API_VERSION } from '../../../shared/contracts'
import {
  SAVED_KEYS_KEY,
  savedKeysFromUnknown,
} from '../../../shared/operator-binding-status.ts'
import styles from './RecoveryFileSave.module.css'

/** Which keys have a backup. Undefined until storage has answered. */
export function useSavedKeys(): Set<string> | undefined {
  const [saved, setSaved] = useState<Set<string>>()
  useEffect(() => {
    let live = true
    void browser.storage.local
      .get(SAVED_KEYS_KEY)
      .then((data: Record<string, unknown>) => {
        if (live) setSaved(savedKeysFromUnknown(data[SAVED_KEYS_KEY]))
      })
      .catch(() => undefined)
    const onChange = (
      changes: Record<string, { newValue?: unknown }>,
      area: string,
    ) => {
      const change = area === 'local' ? changes[SAVED_KEYS_KEY] : undefined
      if (change) setSaved(savedKeysFromUnknown(change.newValue))
    }
    browser.storage.onChanged.addListener(onChange)
    return () => {
      live = false
      browser.storage.onChanged.removeListener(onChange)
    }
  }, [])
  return saved
}

/** True when one of these keys exists only in this browser. */
export function useUnsavedKey(
  accounts:
    | ReadonlyArray<{ pubkey?: string; readOnly?: boolean; type?: string }>
    | null
    | undefined,
): boolean {
  const saved = useSavedKeys()
  return saved !== undefined && hasUnsavedKey(accounts ?? [], saved)
}

/** Saves one file with every key. `quiet` leaves out the password choice. */
export default function RecoveryFileSave(props: {
  quiet?: boolean
  onSaved?: () => void
}) {
  const [withPassword, setWithPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    if (busy) return
    if (withPassword && password.length < 8) {
      setError(t('key.passwordMin8'))
      return
    }
    if (withPassword && password !== confirm) {
      setError(t('key.passwordsNoMatch'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const file = await rpc<{ filename: string; text: string }>(
        'vault_buildRecoveryFile',
        withPassword ? { password } : {},
      )
      downloadFile(file.text, file.filename)
      await chrome.runtime.sendMessage({
        type: 'MARK_MASTER_BACKUP_DONE',
        version: BACKGROUND_API_VERSION,
      })
      setPassword('')
      setConfirm('')
      setSaved(true)
      props.onSaved?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.save}>
      {props.quiet ? null : (
        <>
          <label className={styles.option}>
            <input
              type="checkbox"
              checked={withPassword}
              disabled={busy}
              onChange={(event) => {
                setWithPassword(event.target.checked)
                setError('')
              }}
            />
            {t('recovery.passwordOption')}
          </label>
          {withPassword ? (
            <>
              <Input
                type="password"
                showToggle
                aria-label={t('key.passwordMinChars')}
                placeholder={t('key.passwordMinChars')}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <Input
                type="password"
                aria-label={t('key.confirmPassword')}
                placeholder={t('key.confirmPassword')}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </>
          ) : null}
          <p className={styles.note}>
            {withPassword
              ? t('recovery.passwordNote')
              : t('recovery.noPasswordNote')}
          </p>
        </>
      )}
      <Button
        small
        variant={props.quiet || saved ? 'secondary' : undefined}
        disabled={busy}
        onClick={() => void save()}
      >
        {busy ? t('common.saving') : t('recovery.save')}
      </Button>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className={styles.note} role="status">
          {t('recovery.saved')}
        </p>
      ) : null}
    </div>
  )
}
