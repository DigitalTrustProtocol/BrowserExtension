import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { rpc } from '@shared/rpc.ts'
import { t, isLanguageChosen } from '@lib/i18n.js'
import { BACKGROUND_API_VERSION } from '../../../shared/contracts.ts'
import { boundTwitterIdsOf, isWritableNostrAccount } from '../../../accounts/x-binding.ts'
import type { WizardStart } from '../../../shared/wizardMachine.ts'
import { giveDataConsent } from '../../../shared/data-consent.ts'
import { useAccount } from '../../context/AccountContext'
import AttentionXPanel from './AttentionXPanel'
import Card from '@components/Card/Card'
import Button from '@components/Button/Button'
import EmptyState from '@components/EmptyState/EmptyState'
import LangStep from '../Wizard/LangStep'
import { IconGlobe } from '@assets'
import styles from './HomeTab.module.css'

export function PanelEmpty({
  text,
  hint,
  children,
}: {
  text: string
  hint?: string
  children?: ReactNode
}) {
  return (
    <div className={styles.centerWrap}>
      <Card className={styles.emptyState}>
        <EmptyState
          icon={<IconGlobe size={32} strokeWidth="1.5" />}
          text={text}
          {...(hint ? { hint } : {})}
        >
          {children}
        </EmptyState>
      </Card>
    </div>
  )
}

/** First start, and after the last key is gone: one click makes a key. */
export function StartPanel({
  xHandle,
  onStart,
}: {
  xHandle?: string
  onStart: (start: WizardStart) => void
}) {
  const [langReady, setLangReady] = useState(isLanguageChosen())
  if (!langReady) {
    return <LangStep onSelect={() => setLangReady(true)} />
  }
  return (
    <PanelEmpty text={t('justWorks.readyTitle')} hint={t('start.hint')}>
      <div className={styles.gateActions}>
        <Button onClick={() => onStart('easy')}>
          {t('start.create')}
        </Button>
        <p className={styles.gateNote}>
          {xHandle ? `${t('start.linked', { x: `@${xHandle}` })} ` : ''}
          {t('wizard.easySyncHint')}
        </p>
        <Button variant="secondary" onClick={() => onStart('haveKey')}>
          {t('start.haveKey')}
        </Button>
      </div>
    </PanelEmpty>
  )
}

const PRIVACY_POLICY_URL =
  'https://digitaltrustprotocol.github.io/BrowserExtension/privacy.html'

/** X normally says who is signed in within a second after the yes, a narrow page in five. */
const X_ANSWER_WAIT_MS = 6_000

/** What Attention reads and sends, before it does. Still one click to a key. */
export function ConsentPanel({
  hasKeys,
  onAgreed,
}: {
  hasKeys: boolean
  /** Who is signed in on X is read only now. The panel goes on when that is known. */
  onAgreed: (start: WizardStart | null) => void
}) {
  const [langReady, setLangReady] = useState(isLanguageChosen())
  const [agreed, setAgreed] = useState(false)
  const [slow, setSlow] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!agreed) return
    const timer = setTimeout(() => setSlow(true), X_ANSWER_WAIT_MS)
    return () => clearTimeout(timer)
  }, [agreed])
  if (!langReady) {
    return <LangStep onSelect={() => setLangReady(true)} />
  }
  if (slow) {
    // An X tab from before the installation has no page script yet.
    return (
      <PanelEmpty text={t('account.resolvingXId')} hint={t('account.missingXId')} />
    )
  }
  const agree = async (start: WizardStart | null) => {
    setError('')
    setAgreed(true)
    try {
      onAgreed(start)
      await giveDataConsent()
    } catch (caught: unknown) {
      setAgreed(false)
      setError(caught instanceof Error ? caught.message : t('common.error'))
    }
  }
  return (
    <PanelEmpty text={t('start.before')}>
      <div className={styles.consent}>
        <p>{t('start.reads')}</p>
        <p>{t('start.live')}</p>
        <p>
          {t('start.noAds')}{' '}
          <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">
            {t('start.privacy')}
          </a>
        </p>
      </div>
      <div className={styles.gateActions}>
        {hasKeys ? (
          <Button disabled={agreed} onClick={() => void agree(null)}>
            {t('start.agree')}
          </Button>
        ) : (
          <>
            <Button disabled={agreed} onClick={() => void agree('easy')}>
              {t('start.agreeCreate')}
            </Button>
            <Button
              variant="secondary"
              disabled={agreed}
              onClick={() => void agree('haveKey')}
            >
              {t('start.agreeHaveKey')}
            </Button>
          </>
        )}
        <Button variant="secondary" disabled={agreed} onClick={() => window.close()}>
          {t('start.notNow')}
        </Button>
        {error ? <p className={styles.gateNote} role="alert">{error}</p> : null}
      </div>
    </PanelEmpty>
  )
}

export function XUnboundGate({
  onOpenWizard,
  onOpenBindings,
}: {
  onOpenWizard: () => void
  onOpenBindings: (twitterId?: string) => void
}) {
  const {
    accounts,
    active,
    chromeForAccount,
    activeXTwitterId,
    activeXHandle,
    reload,
    reloadOperatorBindings,
  } = useAccount()
  const [bindBusy, setBindBusy] = useState(false)
  const [bindError, setBindError] = useState('')

  const selectedWritable = useMemo(() => {
    if (!active) return null
    return isWritableNostrAccount(active) ? active : null
  }, [active])

  const selectedLabel = useMemo(() => {
    if (!selectedWritable) return ''
    return chromeForAccount(selectedWritable).displayName
  }, [selectedWritable, chromeForAccount])

  const xLabel = activeXHandle
    ? `@${activeXHandle}`
    : t('account.thisXUser')
  const hasAnyWritable = (accounts ?? []).some((a) =>
    isWritableNostrAccount(a),
  )
  const reuseOtherX =
    Boolean(selectedWritable) &&
    boundTwitterIdsOf(selectedWritable!).length > 0

  return (
    <PanelEmpty
      text={t('account.unboundGateTitle', { x: xLabel })}
      hint={
        reuseOtherX
          ? t('account.reuseHint', { name: selectedLabel, x: xLabel })
          : selectedWritable
            ? t('account.unboundGateHint', { x: xLabel })
            : hasAnyWritable
              ? t('account.selectExistingHint', { x: xLabel })
              : t('account.needsCreateHint', { x: xLabel })
      }
    >
      <div className={styles.gateActions}>
        {selectedWritable && activeXTwitterId ? (
          <Button
            small
            disabled={bindBusy}
            onClick={() => {
              setBindError('')
              setBindBusy(true)
              void rpc('bindAccountToX', {
                accountId: selectedWritable.id,
                twitterId: activeXTwitterId,
              })
                .then(() =>
                  Promise.all([reload(), reloadOperatorBindings()]),
                )
                .catch((err: unknown) => {
                  setBindError(
                    err instanceof Error ? err.message : String(err),
                  )
                })
                .finally(() => setBindBusy(false))
            }}
          >
            {bindBusy
              ? t('common.saving')
              : t('account.useExistingNostr', { name: selectedLabel })}
          </Button>
        ) : null}
        <Button small variant="secondary" onClick={onOpenWizard}>
          {t('account.createNewNostr')}
        </Button>
        <Button
          small
          variant="secondary"
          onClick={() => onOpenBindings(activeXTwitterId ?? undefined)}
        >
          {t('account.openBindings')}
        </Button>
      </div>
      {bindError ? (
        <div style={{ marginTop: 8 }}>{bindError}</div>
      ) : null}
    </PanelEmpty>
  )
}

/**
 * xHome body only. Session gates (unlock, first-run, unbound, site)
 * live on snapshot.route in PopupApp.
 */
export default function HomeTab({
  onOpenIdentity,
  onOpenLiveWizard,
}: {
  onOpenIdentity?: () => void
  onOpenLiveWizard?: () => void
}) {
  return (
    <>
      <AttentionXPanel
        onOpenIdentity={onOpenIdentity}
        onOpenLiveWizard={onOpenLiveWizard}
      />
    </>
  )
}
