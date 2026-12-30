import { useEffect, useState } from 'react'
import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionResponse,
} from '../../../shared/contracts'
import type { NetworkSizeState } from '../../../shared/network-size'
import { subscribeStateTopic } from '../../../shared/state-topics'
import styles from './SignerVolumeNotice.module.css'

const REFRESH_DELAY_MS = 1_000

/**
 * People reveal people, so a network is read in rounds. Until the last one,
 * a score may still change.
 */
export function NetworkSettlingNotice() {
  const [size, setSize] = useState<NetworkSizeState>()
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () => {
      timer = undefined
      void chrome.runtime
        .sendMessage({ type: 'GET_NETWORK_SIZE', version: BACKGROUND_API_VERSION })
        .then((response: ExtensionResponse<NetworkSizeState>) => {
          if (!cancelled && response?.ok) setSize(response.data)
        })
        .catch(() => undefined)
    }
    load()
    const stop = subscribeStateTopic('trustGraph', () => {
      timer ??= setTimeout(load, REFRESH_DELAY_MS)
    })
    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
      stop()
    }
  }, [])
  if (!size?.settling) return null
  return (
    <p className={styles.muted} role="status">
      {t(size.people === 1 ? 'panel.networkSettlingOne' : 'panel.networkSettling', {
        people: size.people.toLocaleString(),
      })}
    </p>
  )
}
