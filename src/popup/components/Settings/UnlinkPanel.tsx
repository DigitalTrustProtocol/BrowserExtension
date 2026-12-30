import { useEffect, useState } from 'react'
import { rpc } from '@shared/rpc.ts'
import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type XBioEditPreview,
  X_EDIT_PROFILE_URL,
} from '../../../shared/contracts'
import Button from '@components/Button/Button'
import Card from '@components/Card/Card'
import { SectionHint, SectionLabel } from '@components/SectionLabel/SectionLabel'
import styles from './SecuritySection.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

type UnlinkStep = 'bio' | 'local' | 'done'

interface UnlinkPanelProps {
  accountId: string
  accountLabel: string
  twitterId: string
  handle?: string | null
  onDone: () => void
  onCancel: () => void
}

/**
 * Staged Unlink: suggest a bio without the key → withdraw the kind 37911
 * self-bind while still bound → unbind.
 * Bio step never scrapes the content script — user removes npub on X manually.
 */
export default function UnlinkPanel({
  accountId,
  accountLabel,
  twitterId,
  handle,
  onDone,
  onCancel,
}: UnlinkPanelProps) {
  const [step, setStep] = useState<UnlinkStep>('bio')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [bioPreview, setBioPreview] = useState<XBioEditPreview | null>(null)

  const resolvedHandle = handle?.replace(/^@/, '') || ''

  useEffect(() => {
    if (!resolvedHandle) return
    void axRequest<XBioEditPreview>({
      type: 'PREPARE_X_BIO_EDIT',
      version: BACKGROUND_API_VERSION,
      handle: resolvedHandle,
      twitterId,
      removeNpub: true,
    })
      .then((preview) => setBioPreview(preview))
      .catch(() => setBioPreview(null))
  }, [resolvedHandle, twitterId])

  // Empty when the bio is only the key, or could not be read.
  const bioWithoutKey = bioPreview?.suggestedBio.trim() ? bioPreview.suggestedBio : ''

  const copyBioAndOpen = async () => {
    setBusy(true)
    setError('')
    try {
      if (bioWithoutKey) {
        await navigator.clipboard.writeText(bioWithoutKey)
        setCopied(true)
      }
      window.open(X_EDIT_PROFILE_URL, '_blank', 'noopener,noreferrer')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const finishLocalUnlink = async () => {
    setBusy(true)
    setError('')
    try {
      await axRequest({
        type: 'CLEAR_X_IDENTITY_SIDES',
        version: BACKGROUND_API_VERSION,
        twitterId,
        bio: true,
        selfBind: true,
      })
      await rpc('unbindAccountFromX', { accountId, twitterId })
      setStep('done')
      onDone()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <SectionLabel>
        {t('account.unlinkTitle', { name: accountLabel })}
      </SectionLabel>
      <SectionHint>{t('account.unlinkHint')}</SectionHint>
      {error ? <div className={styles.error}>{error}</div> : null}

      {step === 'bio' ? (
        <div className={styles.passwordSection}>
          <SectionHint>
            {t(bioWithoutKey ? 'account.unlinkBioHint' : 'account.unlinkBioByHand')}
          </SectionHint>
          {bioWithoutKey ? (
            <label className={styles.fieldLabel}>
              {t('account.unlinkCopyBio')}
              <textarea
                className={styles.fieldTextarea}
                rows={4}
                readOnly
                value={bioWithoutKey}
              />
            </label>
          ) : null}
          <div className={styles.confirmActions}>
            <Button small disabled={busy} onClick={() => void copyBioAndOpen()}>
              {copied
                ? t('account.unlinkBioCopied')
                : t(bioWithoutKey ? 'account.unlinkCopyBio' : 'bio.openProfile')}
            </Button>
            <Button
              small
              variant="secondary"
              disabled={busy}
              onClick={() => setStep('local')}
            >
              {t('account.unlinkSkip')}
            </Button>
          </div>
        </div>
      ) : null}

      {step === 'local' ? (
        <div className={styles.passwordSection}>
          <SectionHint>{t('account.unlinkLocalHint')}</SectionHint>
          <div className={styles.confirmActions}>
            <Button
              small
              disabled={busy}
              onClick={() => void finishLocalUnlink()}
            >
              {busy ? t('common.saving') : t('account.unlinkConfirm')}
            </Button>
            <Button
              small
              variant="secondary"
              disabled={busy}
              onClick={onCancel}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  )
}
