import { useEffect, useState } from 'react'
import {
  BACKGROUND_API_VERSION,
  type AppMode,
  type CockpitState,
  type DemoWotStatus,
  type ExtensionRequest,
  type ExtensionResponse,
  type GraphServerState,
  type PublicExtensionState,
  APP_MODE_STORAGE_KEY,
  DEFAULT_APP_MODE,
  parseAppMode,
} from '../../../shared/contracts'
import { graphServerHost } from '../../../shared/server-list'
import { t } from '@lib/i18n.js'
import { usePanelSession } from '../../context/PanelSessionContext'
import { useAccount } from '../../context/AccountContext'
import { useVault } from '../../context/VaultContext'
import { liveSetupIssues } from '../../../shared/operator-binding-status.ts'
import { isWritableNostrAccount } from '../../../accounts/x-binding.ts'
import Button from '@components/Button/Button'
import Card from '@components/Card/Card'
import RecoveryFileSave, { useUnsavedKey } from '../Vault/RecoveryFileSave'
import { showsServerMode } from '../../../shared/app-mode'
import { subscribeStateTopic } from '../../../shared/state-topics'
import { FirstStepCard, useFirstStep } from './FirstStepCard'
import ModeCard from './ModeCard'
import { NetworkSettlingNotice } from './NetworkSettlingNotice'
import { SignerVolumeList } from './SignerVolumeNotice'
import styles from './AttentionXPanel.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

async function loadDemoCount(): Promise<number> {
  const status = await axRequest<DemoWotStatus>({
    type: 'GET_DEMO_WOT_STATUS',
    version: BACKGROUND_API_VERSION,
  })
  return status.eventCount
}

const LIVE_COUNT_DELAY_MS = 1_000

/** Always in this order, so that nothing trades places when the mode changes. */
const MODES: readonly AppMode[] = ['production', 'demo']
const MODES_WITH_SERVER: readonly AppMode[] = ['server', ...MODES]

export default function AttentionXPanel(props: {
  onOpenIdentity?: () => void
  onOpenLiveWizard?: () => void
}) {
  const { snapshot } = usePanelSession()
  const { operatorBindings, accounts } = useAccount()
  const { exists: vaultExists, locked: vaultLocked } = useVault()
  const unsavedKey = useUnsavedKey(accounts)
  const [state, setState] = useState<PublicExtensionState>()
  const [cockpit, setCockpit] = useState<CockpitState>()
  const [error, setError] = useState('')
  const [switching, setSwitching] = useState<{ from: AppMode; to: AppMode }>()
  const [demoWotCount, setDemoWotCount] = useState(0)
  const [appMode, setAppMode] = useState<AppMode>(
    snapshot?.appMode ?? DEFAULT_APP_MODE,
  )
  const [serverHost, setServerHost] = useState('graph.trust.dance')
  // The mode the numbers on screen belong to.
  const [loadedMode, setLoadedMode] = useState<AppMode>()
  const extensionStateReady = loadedMode === appMode

  useEffect(() => {
    void axRequest<{ mode: AppMode }>({
      type: 'GET_APP_MODE',
      version: BACKGROUND_API_VERSION,
    })
      .then((result) => setAppMode(result.mode))
      .catch(() => undefined)
    void axRequest<GraphServerState>({
      type: 'GET_GRAPH_SERVERS',
      version: BACKGROUND_API_VERSION,
    })
      .then((result) => {
        if (result.selected) setServerHost(graphServerHost(result.selected))
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    void chrome.storage.local
      .get(APP_MODE_STORAGE_KEY)
      .then((data: Record<string, unknown>) => {
        if (data[APP_MODE_STORAGE_KEY] !== undefined) {
          setAppMode(parseAppMode(data[APP_MODE_STORAGE_KEY]))
        }
      })

    const listener = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== 'local') return
      const modeChange = changes[APP_MODE_STORAGE_KEY]
      if (modeChange) {
        setAppMode(parseAppMode(modeChange.newValue))
      }
    }
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const [next, nextCockpit, demoCount] = await Promise.all([
          axRequest<PublicExtensionState>({ type: 'GET_STATE' }),
          axRequest<CockpitState>({ type: 'GET_COCKPIT_STATE' }).catch(
            () => undefined,
          ),
          loadDemoCount().catch(() => undefined),
        ])
        if (cancelled) return
        setState(next)
        if (nextCockpit) setCockpit(nextCockpit)
        if (demoCount !== undefined) setDemoWotCount(demoCount)
        setLoadedMode(appMode)
      } catch {
        if (cancelled) return
        setLoadedMode(appMode)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [appMode])

  // Demo data grows with the accounts the user sees on X.
  useEffect(() => {
    if (appMode !== 'demo') return
    let cancelled = false
    const stop = subscribeStateTopic('trustGraph', (message) => {
      if (message.scope === 'ratings') return
      void loadDemoCount()
        .then((count) => {
          if (!cancelled) setDemoWotCount(count)
        })
        .catch(() => undefined)
    })
    return () => {
      cancelled = true
      stop()
    }
  }, [appMode])

  // In Live the user's own trust, and what others say. A sync brings many at once.
  useEffect(() => {
    if (appMode !== 'production') return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = subscribeStateTopic('trustGraph', (message) => {
      if (message.scope === 'ratings') return
      timer ??= setTimeout(() => {
        timer = undefined
        void axRequest<PublicExtensionState>({ type: 'GET_STATE' })
          .then((next) => {
            if (!cancelled) setState(next)
          })
          .catch(() => undefined)
      }, LIVE_COUNT_DELAY_MS)
    })
    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
      stop()
    }
  }, [appMode])

  const switchTo = (mode: AppMode) => {
    setSwitching({ from: appMode, to: mode })
    setError('')
    void axRequest<{ mode: AppMode; seeded: boolean }>({
      type: 'SET_APP_MODE',
      version: BACKGROUND_API_VERSION,
      mode,
    })
      // The numbers follow the mode.
      .then((result) => setAppMode(result.mode))
      .catch((caught: unknown) => {
        setError(
          caught instanceof Error ? caught.message : t('panel.modeSwitchFailed'),
        )
      })
      .finally(() => setSwitching(undefined))
  }

  // The worker stores the new mode halfway. The page changes when the switch is done.
  const shownMode = switching?.from ?? appMode
  const firstStep = useFirstStep(shownMode === 'production' && extensionStateReady ? state?.pubkey : undefined)
  const trustEvents = state?.cachedEventCount ?? 0
  const xIdentities = cockpit?.storage.stores.avatars ?? 0
  const signedInBinding = operatorBindings.find((row) => row.signedIn)
  const hasRealWritable = (accounts ?? []).some((row) =>
    isWritableNostrAccount(row),
  )
  const choose = (mode: AppMode) => {
    if (mode === 'production' && !hasRealWritable) props.onOpenLiveWizard?.()
    else switchTo(mode)
  }
  const liveSetupIncomplete =
    (switching?.from ?? snapshot?.appMode ?? appMode) === 'production' &&
    Boolean(
      // The recovery file has its own line below.
      signedInBinding &&
        liveSetupIssues(signedInBinding.completeness).some(
          (issue) => issue !== 'backup',
        ),
    )

  return (
    <Card className={styles.panel}>
      {firstStep ? <FirstStepCard step={firstStep} /> : null}

      {liveSetupIncomplete && props.onOpenIdentity ? (
        <div className={styles.suggestStrip}>
          <Button
            small
            // One thing at a time: before that nobody has anything to hear.
            variant={firstStep === 'trust' ? 'secondary' : 'primary'}
            className={styles.bioSuggestButton}
            onClick={props.onOpenIdentity}
          >
            <span className={styles.bioSuggestLabel}>
              {t('account.completeSetup')}
            </span>
          </Button>
          <p className={styles.hint}>{t('account.completeSetupHint')}</p>
        </div>
      ) : null}

      {unsavedKey && vaultExists && !vaultLocked ? (
        <div className={styles.suggestStrip}>
          <p className={styles.hint}>{t('recovery.reminder')}</p>
          <RecoveryFileSave quiet />
        </div>
      ) : null}

      <div className={styles.modes} role="group" aria-label={t('panel.modeAria')}>
        {(showsServerMode(appMode) ? MODES_WITH_SERVER : MODES).map((mode) => (
          <ModeCard
            key={mode}
            mode={mode}
            state={
              switching
                ? mode === switching.to
                  ? 'going'
                  : mode === switching.from
                    ? 'leaving'
                    : 'off'
                : mode === appMode
                  ? 'on'
                  : 'off'
            }
            {...(switching
              ? { from: switching.from }
              : { onSwitch: () => choose(mode) })}
            {...(mode === 'demo'
              ? { note: t('panel.modeKeepsLive') }
              : mode === 'production' && appMode === 'demo'
                ? { note: t('panel.modeDeletesDemo') }
                : {})}
          >
            {mode === 'server' ? (
              <p className={styles.serverBanner}>
                {t('panel.serverBanner', { host: serverHost })}
              </p>
            ) : null}
            {mode === 'server' && state?.vaultLocked ? (
              <p className={styles.hint}>{t('panel.serverUnlock')}</p>
            ) : null}
            {extensionStateReady ? (
              <dl className={styles.stats}>
                {mode === 'server' ? null : (
                  <div>
                    <dt>{t(mode === 'demo' ? 'panel.demoEvents' : 'panel.trustStatements')}</dt>
                    <dd>{mode === 'demo' ? demoWotCount : trustEvents}</dd>
                  </div>
                )}
                <div>
                  <dt>{t('panel.xIdentities')}</dt>
                  <dd>{xIdentities}</dd>
                </div>
              </dl>
            ) : (
              <p className={`${styles.hint} ${styles.hintBusy}`} role="status">
                <span className={styles.inlineSpinner} aria-hidden="true" />
                {t('common.loading')}
              </p>
            )}
          </ModeCard>
        ))}
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {shownMode === 'production' ? (
        <>
          <NetworkSettlingNotice />
          <SignerVolumeList />
        </>
      ) : null}
    </Card>
  )
}
