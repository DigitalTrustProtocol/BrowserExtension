import { useRef, useState } from 'react'
import { rpc } from '@shared/rpc.ts'
import { t } from '@lib/i18n.js'
import Button from '@components/Button/Button'
import Input from '@components/Input/Input'
import styles from './WizardOverlay.module.css'

/** Far above any file this extension saves. */
const MAX_FILE_BYTES = 256 * 1024

type OpenResult =
  | { ok: true; restored: number; alreadyHere: number; account: unknown }
  | {
      ok: false
      reason: 'unreadable' | 'newer' | 'password' | 'wrongPassword' | 'vaultLocked'
    }

const PROBLEM_KEYS = {
  unreadable: 'recovery.unreadable',
  newer: 'recovery.newer',
  wrongPassword: 'recovery.wrongPassword',
  vaultLocked: 'recovery.vaultLocked',
} as const

/** Pick a recovery file and put its keys back. */
export default function RecoveryFileStep(props: {
  onRestored: (account: unknown) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; text: string }>()
  const [needsPassword, setNeedsPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const open = async (text: string, filePassword?: string) => {
    setBusy(true)
    setMessage('')
    try {
      const result = await rpc<OpenResult>('onboarding_openRecoveryFile', {
        text,
        ...(filePassword ? { password: filePassword } : {}),
      })
      if (!result.ok) {
        if (result.reason === 'password') setNeedsPassword(true)
        else setMessage(t(PROBLEM_KEYS[result.reason]))
        return
      }
      if (result.restored === 0) {
        setMessage(t('recovery.alreadyHere'))
        return
      }
      props.onRestored(result.account)
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  const choose = async (picked: File | undefined) => {
    if (!picked) return
    setNeedsPassword(false)
    setPassword('')
    setMessage('')
    if (picked.size > MAX_FILE_BYTES) {
      setFile(undefined)
      setMessage(t('recovery.unreadable'))
      return
    }
    const next = { name: picked.name, text: await picked.text() }
    setFile(next)
    await open(next.text)
  }

  return (
    <div className={styles.step}>
      <h2 className={styles.stepTitle}>{t('recovery.have')}</h2>
      <p className={styles.stepDesc}>{t('recovery.openDesc')}</p>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept=".json,.txt,.ncryptsec"
        aria-label={t('recovery.choose')}
        onChange={(event) => {
          const picked = event.target.files?.[0]
          // The same file can be chosen again after a mistake.
          event.target.value = ''
          void choose(picked)
        }}
      />
      {file ? <p className={styles.stepDesc}>{file.name}</p> : null}
      {needsPassword && file ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (password && !busy) void open(file.text, password)
          }}
        >
          <div className={styles.formGroup}>
            <label htmlFor="recovery-file-password">
              {t('recovery.passwordNeeded')}
            </label>
            <Input
              id="recovery-file-password"
              type="password"
              showToggle
              autoFocus
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <div className={styles.stepActions}>
            <Button type="submit" disabled={busy || !password}>
              {busy ? t('common.loading') : t('recovery.open')}
            </Button>
          </div>
        </form>
      ) : null}
      {message ? (
        <div className={styles.error} role="alert">
          {message}
        </div>
      ) : null}
      <div className={styles.stepActions}>
        <Button
          variant={needsPassword ? 'secondary' : undefined}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {t('recovery.choose')}
        </Button>
      </div>
    </div>
  )
}
