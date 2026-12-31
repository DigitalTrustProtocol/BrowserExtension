import { useEffect, useState } from 'react'
import { IconWarning } from '@assets'
import Button from '@components/Button/Button'
import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionResponse,
} from '../../../shared/contracts'
import type { PageFault, PageFaultState } from '../../../shared/page-fault'
import { PROBLEMS_PAGE } from '../../../shared/problem-reports'
import { subscribeStateTopic } from '../../../shared/state-topics'
import styles from './SignerVolumeNotice.module.css'

/** Chrome says when the new version is downloaded. If it already was, it says nothing. */
const DOWNLOAD_WAIT_MS = 10_000

type Update = 'unasked' | 'checking' | 'none' | 'wait' | 'failed' | 'ready'

function usePageFault(): PageFault | undefined {
  const [fault, setFault] = useState<PageFault>()
  useEffect(() => {
    let cancelled = false
    void chrome.runtime
      .sendMessage({ type: 'GET_PAGE_FAULT', version: BACKGROUND_API_VERSION })
      .then((response: ExtensionResponse<PageFaultState>) => {
        if (!cancelled && response?.ok) setFault(response.data?.fault)
      })
      .catch(() => undefined)
    const stop = subscribeStateTopic('pageFault', (message) => {
      cancelled = true // Newer than the answer that may still come
      setFault(message.fault)
    })
    return () => {
      cancelled = true
      stop()
    }
  }, [])
  return fault
}

/** Asks Chrome, which asks its store. Nobody has to look there. */
async function checkForUpdate(): Promise<Update> {
  try {
    let downloaded: () => void = () => {}
    const download = new Promise<void>((resolve) => {
      downloaded = resolve
    })
    chrome.runtime.onUpdateAvailable.addListener(downloaded)
    try {
      const { status } = await chrome.runtime.requestUpdateCheck()
      if (status === 'throttled') return 'wait'
      if (status !== 'update_available') return 'none'
      await Promise.race([
        download,
        new Promise((resolve) => setTimeout(resolve, DOWNLOAD_WAIT_MS)),
      ])
      return 'ready'
    } finally {
      chrome.runtime.onUpdateAvailable.removeListener(downloaded)
    }
  } catch {
    return 'failed'
  }
}

/** Marks are missing because X has changed. It goes away by itself once they are back. */
export function PageFaultNotice() {
  const fault = usePageFault()
  const [update, setUpdate] = useState<Update>('unasked')
  if (!fault) return null
  return (
    <section className={styles.notice} aria-label={t('panel.pageFault.title')}>
      <h3 className={styles.title}>
        <IconWarning size={14} aria-hidden="true" />
        {t('panel.pageFault.title')}
      </h3>
      <p className={styles.text}>{t(`panel.pageFault.${fault}`)}</p>
      {update !== 'unasked' ? (
        <p className={styles.text} role="status">
          {t(`panel.pageFault.update.${update}`)}
        </p>
      ) : null}
      <div className={styles.actions}>
        {update === 'ready' ? (
          <Button small onClick={() => chrome.runtime.reload()}>
            {t('panel.pageFault.restart')}
          </Button>
        ) : (
          <Button
            small
            variant="secondary"
            disabled={update === 'checking'}
            onClick={() => {
              setUpdate('checking')
              void checkForUpdate().then(setUpdate)
            }}
          >
            {t('panel.pageFault.check')}
          </Button>
        )}
        <Button
          small
          variant="secondary"
          onClick={() => {
            void chrome.runtime
              .sendMessage({
                type: 'OPEN_GRAPH_PAGE',
                version: BACKGROUND_API_VERSION,
                url: `${chrome.runtime.getURL('src/cockpit/index.html')}?page=${PROBLEMS_PAGE}`,
              })
              .catch(() => undefined)
          }}
        >
          {t('settings.problems')}
        </Button>
      </div>
    </section>
  )
}
