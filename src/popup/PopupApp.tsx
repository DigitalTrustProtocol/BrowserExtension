import React, { useEffect, useState } from 'react'
import browser from '@shared/browser.ts'
import { rpcNotify } from '@shared/rpc.ts'
import { BACKGROUND_API_VERSION } from '@shared/contracts.ts'
import {
  buildGraphPageUrl,
  subjectNodeId,
  type GraphPageMode,
} from '@shared/graph-deeplink.ts'
import {
  isPanelMessageOnlyRoute,
  panelNotesBodyVisible,
  type PanelRoute,
  type PanelSessionSnapshot,
} from '../shared/panel-session.ts'
import { t } from '@lib/i18n.js'
import { STARTER_ACCOUNTS } from '../shared/starter-accounts.ts'
import type { WizardStart } from '../shared/wizardMachine.ts'
import { isWritableNostrAccount } from '../accounts/x-binding.ts'
import '@shared/theme.css'
import { setAppMode } from './app-mode'
import { usePanelOpenSignal } from './usePanelOpenSignal'
import { shouldAskStarters } from './starter-pending'
import { isModeQuestionOpen } from '../shared/mode-question'
import styles from './PopupApp.module.css'
import { AccountProvider, useAccount } from './context/AccountContext'
import { VaultProvider } from './context/VaultContext'
import { PanelSessionProvider, usePanelSession } from './context/PanelSessionContext'
import { ViewerProvider } from './context/ViewerContext'
import TopoBg from '@components/TopoBg/TopoBg'
import Splash from '@components/Splash/Splash'
import Button from '@components/Button/Button'
import TopBar from './components/TopBar/TopBar'
import HomeTab, {
  ConsentPanel,
  PanelEmpty,
  StartPanel,
  XUnboundGate,
} from './components/Home/HomeTab'
import { PageFaultNotice } from './components/Home/PageFaultNotice'
import SubjectNotes from './components/Home/SubjectNotes'
import MenuOverlay from './components/Menu/MenuOverlay'
import WizardOverlay from './components/Wizard/WizardOverlay'
import UnlockModal from './components/Vault/UnlockModal'

type OverlayType = 'menu' | 'wizard' | null

function closePanelNotes(): void {
  void chrome.runtime.sendMessage({ type: 'CLOSE_PANEL_NOTES' }).catch(
    () => undefined,
  )
}

function UnsupportedSite() {
  return (
    <PanelEmpty
      text={t('home.unsupportedSite')}
      hint={t('home.unsupportedSiteHint')}
    >
      <Button
        small
        onClick={() => {
          void chrome.tabs
            .create({ url: 'https://x.com/home' })
            .catch(() => undefined)
        }}
      >
        {t('home.openX')}
      </Button>
    </PanelEmpty>
  )
}

function MessageOnlyBody({ snapshot }: { snapshot: PanelSessionSnapshot }) {
  const route: PanelRoute = snapshot.route
  switch (route) {
    case 'unsupportedSite':
    case 'noSite':
    case 'offXHome':
      return <UnsupportedSite />
    case 'xLoggedOut':
      return (
        <PanelEmpty
          text={t('home.xLoggedOut')}
          hint={t('home.xLoggedOutHint')}
        />
      )
    case 'xUnknown':
      return (
        <PanelEmpty
          text={t('account.resolvingXId')}
          hint={t('account.missingXId')}
        >
          <Button
            small
            onClick={() => {
              void chrome.runtime
                .sendMessage({
                  type: 'ENSURE_ACTIVE_X_ACCOUNT',
                  version: BACKGROUND_API_VERSION,
                })
                .catch(() => undefined)
            }}
          >
            {t('home.retry')}
          </Button>
        </PanelEmpty>
      )
    default:
      return <UnsupportedSite />
  }
}

function PanelRouteBody({
  snapshot,
  onOpenWizard,
  onOpenLiveWizard,
  onStart,
  onAgreed,
  onOpenBindings,
}: {
  snapshot: PanelSessionSnapshot
  onOpenWizard: () => void
  onOpenLiveWizard: () => void
  onStart: (start: WizardStart) => void
  onAgreed: (start: WizardStart | null) => void
  onOpenBindings: (twitterId?: string) => void
}) {
  const route: PanelRoute = snapshot.route
  switch (route) {
    case 'unsupportedSite':
    case 'noSite':
    case 'offXHome':
    case 'xLoggedOut':
    case 'xUnknown':
      return <MessageOnlyBody snapshot={snapshot} />
    case 'integrity':
      return (
        <PanelEmpty
          text={t('common.error')}
          hint={t('home.siteInfoError')}
        />
      )
    case 'consent':
      return (
        <ConsentPanel
          hasKeys={snapshot.lifecycle === 'active'}
          onAgreed={onAgreed}
        />
      )
    case 'unlock':
    case 'firstRun':
      return null
    case 'justWorks':
      return (
        <PanelEmpty
          text={t('justWorks.settingUp')}
          hint={t('justWorks.settingUpHint')}
        />
      )
    case 'demoChoice':
    case 'afterKeyClear':
      return (
        <StartPanel
          xHandle={
            snapshot.x.kind === 'identified' ? snapshot.x.handle : undefined
          }
          onStart={onStart}
        />
      )
    case 'xUnbound':
      return (
        <XUnboundGate
          onOpenWizard={onOpenWizard}
          onOpenBindings={onOpenBindings}
        />
      )
    case 'xHome':
      return (
        <HomeTab
          onOpenIdentity={() =>
            onOpenBindings(
              snapshot.x.kind === 'identified'
                ? snapshot.x.twitterId
                : undefined,
            )
          }
          onOpenLiveWizard={onOpenLiveWizard}
        />
      )
    default: {
      const _exhaustive: never = route
      return _exhaustive
    }
  }
}

function PopupInner() {
  const [activeOverlay, setActiveOverlay] = useState<OverlayType>(null)
  const [wizardLiveIntent, setWizardLiveIntent] = useState(false)
  const [wizardStart, setWizardStart] = useState<WizardStart | null>(null)
  /** What was chosen on the consent screen, until the X user is known. */
  const [agreedStart, setAgreedStart] = useState<WizardStart | null>(null)
  const [menuInitialSection, setMenuInitialSection] = useState<string | null>(
    null,
  )
  const account = useAccount()
  const { snapshot } = usePanelSession()
  const notesOpen = snapshot ? panelNotesBodyVisible(snapshot) : false
  const unlockFromRoute = snapshot?.route === 'unlock'
  const wizardFromRoute = snapshot?.route === 'firstRun'
  const hasRealAccounts = (account.accounts ?? []).some((row) =>
    isWritableNostrAccount(row),
  )

  // The first key changes the route. The wizard still has a question to ask.
  useEffect(() => {
    if (wizardFromRoute) setActiveOverlay('wizard')
  }, [wizardFromRoute])

  const route = snapshot?.route
  useEffect(() => {
    if (!agreedStart || route === undefined || route === 'consent') return
    setAgreedStart(null)
    if (route !== 'demoChoice' && route !== 'afterKeyClear') return
    setWizardStart(agreedStart)
    setWizardLiveIntent(false)
    setActiveOverlay('wizard')
  }, [agreedStart, route])

  // Whoever closed the panel on a question is asked again. Relays wait for the first.
  const mayAskMode =
    activeOverlay === null && (route === 'xHome' || route === 'xUnbound')
  // Whoever tried Demo first is asked once they are Live.
  const mayAskStarters =
    STARTER_ACCOUNTS.length > 0 &&
    hasRealAccounts &&
    route === 'xHome' &&
    snapshot?.appMode === 'production'
  useEffect(() => {
    if (!mayAskMode) return
    let cancelled = false
    void isModeQuestionOpen()
      .then(async (open): Promise<WizardStart | null> => {
        if (open) return 'mode'
        return mayAskStarters && (await shouldAskStarters()) ? 'starter' : null
      })
      .then((ask) => {
        if (cancelled || !ask) return
        setWizardStart(ask)
        setWizardLiveIntent(false)
        setActiveOverlay('wizard')
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [mayAskMode, mayAskStarters])

  // Trust given in Demo would stay in Demo.
  const goLiveBeforeTrust = async (): Promise<void> => {
    if (wizardLiveIntent && snapshot?.appMode === 'demo') {
      await setAppMode('production')
    }
  }

  const handleWizardComplete = () => {
    const live = wizardLiveIntent
    setWizardLiveIntent(false)
    setActiveOverlay(null)
    account.reload()
    rpcNotify('configUpdated')
    if (live) void setAppMode('production').catch(() => undefined)
  }

  const openGraphPage = (mode: GraphPageMode): void => {
    const subject = snapshot?.intent.selected?.subject
    if (mode === 'path' && !subject) return
    const focus = subject ? subjectNodeId(subject) : undefined
    const url =
      buildGraphPageUrl({
        mode,
        ...(subject && focus ? { subject, focus } : {}),
        baseUrl: browser.runtime.getURL('src/cockpit/index.html'),
      }) || '?'
    void browser.runtime.sendMessage({
      type: 'OPEN_GRAPH_PAGE',
      version: BACKGROUND_API_VERSION,
      url,
    })
  }

  const openWizard = (start: WizardStart | null = null) => {
    setWizardStart(start)
    setWizardLiveIntent(false)
    setActiveOverlay('wizard')
  }

  const openLiveWizard = () => {
    setWizardStart(null)
    setWizardLiveIntent(true)
    setActiveOverlay('wizard')
  }

  const openMenu = (section?: string) => {
    setMenuInitialSection(section ?? null)
    setActiveOverlay('menu')
  }

  const closeMenu = () => {
    setActiveOverlay(null)
    setMenuInitialSection(null)
  }

  return (
    <TopoBg className={`${styles.card}${notesOpen ? ` ${styles.cardNotes}` : ''}`}>
      <div className={styles.stage}>
        {notesOpen ? (
          <div className={styles.coverDock}>
            <TopBar
              onCover
              onClose={closePanelNotes}
              onMenu={() => openMenu()}
              onOpenIdentity={() => openMenu(account.identityMenuSection)}
            />
          </div>
        ) : route === 'consent' ? null : (
          // The menu can add keys and ask relays. First the yes.
          <TopBar
            onMenu={() => openMenu()}
            onOpenIdentity={() => openMenu(account.identityMenuSection)}
          />
        )}
        <div className={styles.scrollArea}>
          {route === 'consent' ? null : <PageFaultNotice />}
          {snapshot && notesOpen ? (
            <SubjectNotes
              selected={snapshot.intent.selected}
              canGoBack={snapshot.intent.canBack}
              canGoForward={snapshot.intent.canForward}
              onPath={() => openGraphPage('path')}
              onGraph={() => openGraphPage('graph')}
            />
          ) : snapshot ? (
            <PanelRouteBody
              snapshot={snapshot}
              onOpenWizard={() => openWizard()}
              onOpenLiveWizard={openLiveWizard}
              onStart={openWizard}
              onAgreed={setAgreedStart}
              onOpenBindings={(twitterId) =>
                openMenu(twitterId ? `bindings/${twitterId}` : 'bindings')
              }
            />
          ) : null}
        </div>
      </div>

      <MenuOverlay
        visible={activeOverlay === 'menu'}
        onClose={closeMenu}
        initialSection={menuInitialSection}
        onOpenWizard={() => openWizard()}
      />

      <WizardOverlay
        visible={wizardFromRoute || activeOverlay === 'wizard'}
        canClose={!wizardFromRoute}
        hasAccounts={hasRealAccounts}
        start={wizardStart}
        askMode={!wizardLiveIntent}
        offerStarters={STARTER_ACCOUNTS.length > 0}
        onBeforeTrust={goLiveBeforeTrust}
        onClose={() => {
          setWizardLiveIntent(false)
          setActiveOverlay(null)
        }}
        onComplete={handleWizardComplete}
      />

      <UnlockModal
        visible={unlockFromRoute}
        fullScreen={unlockFromRoute}
      />
    </TopoBg>
  )
}

function PopupDirector() {
  const { snapshot } = usePanelSession()
  if (!snapshot) {
    return (
      <TopoBg className={styles.card}>
        <Splash visible />
      </TopoBg>
    )
  }
  if (isPanelMessageOnlyRoute(snapshot.route)) {
    return (
      <TopoBg className={styles.card}>
        <div className={styles.stage}>
          <div className={styles.scrollArea}>
            <MessageOnlyBody snapshot={snapshot} />
          </div>
        </div>
      </TopoBg>
    )
  }
  return (
    <AccountProvider>
      <VaultProvider>
        <PopupInner />
      </VaultProvider>
    </AccountProvider>
  )
}

export default function PopupApp() {
  usePanelOpenSignal()
  return (
    <PanelSessionProvider>
      <ViewerProvider>
        <PopupDirector />
      </ViewerProvider>
    </PanelSessionProvider>
  )
}
