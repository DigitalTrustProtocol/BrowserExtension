import { useCallback, useEffect, useRef, useState } from 'react'
import { t } from '@lib/i18n.js'
import { formatTimeAgo } from '@shared/format/time.ts'
import Button from '@components/Button/Button'
import Input from '@components/Input/Input'
import Select from '@components/Select/Select'
import Toggle from '@components/Toggle/Toggle'
import { SectionLabel } from '@components/SectionLabel/SectionLabel'
import {
  BACKGROUND_API_VERSION,
  DEFAULT_APP_MODE,
  type AppMode,
  type ExtensionRequest,
  type ExtensionResponse,
  type WotSyncStatus,
} from '../../../shared/contracts'
import {
  WOT_SYNC_INTERVAL_OPTIONS,
  WOT_SYNC_INTERVAL_PAUSED_MINUTES,
  WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
} from '../../../shared/wot-sync-interval'
import {
  DEFAULT_SYNC_STRATEGY,
  EXTERNAL_PROFILES_DEFAULT,
  type SyncStrategy,
} from '../../../shared/sync-strategy'
import {
  PUBLISH_DELAY_DEFAULT_SECONDS,
  PUBLISH_DELAY_MAX_SECONDS,
  PUBLISH_DELAY_MIN_SECONDS,
} from '../../../shared/publish-delay'
import {
  TIMELINE_REFRESH_DEFAULT_SECONDS,
  TIMELINE_REFRESH_MAX_SECONDS,
  TIMELINE_REFRESH_MIN_SECONDS,
} from '../../../shared/timeline-refresh'
import NetworkSizeControls from './NetworkSizeControls'
import StorageRetentionControls from './StorageRetentionControls'
import styles from './Settings.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

const SYNC_POLL_MS = 2_000

const STRATEGY_OPTIONS: { value: SyncStrategy; labelKey: string }[] = [
  {
    value: 'frontier-interval',
    labelKey: 'settings.dataSync.strategy.interval',
  },
  {
    value: 'frontier-continuous',
    labelKey: 'settings.dataSync.strategy.continuous',
  },
  {
    value: 'global-continuous',
    labelKey: 'settings.dataSync.strategy.subscribeAll',
  },
]

function isLiveState(status: WotSyncStatus): boolean {
  if (status.state === 'partial') return !('result' in status)
  return (
    status.state === 'running' ||
    status.state === 'connecting' ||
    status.state === 'live' ||
    status.state === 'reconnecting'
  )
}

export default function DataSynchronizationSettingsSection() {
  const [strategy, setStrategy] = useState<SyncStrategy>(DEFAULT_SYNC_STRATEGY)
  const [intervalMinutes, setIntervalMinutes] = useState(
    WOT_SYNC_INTERVAL_DEFAULT_MINUTES,
  )
  const [timelineRefreshSeconds, setTimelineRefreshSeconds] = useState(
    TIMELINE_REFRESH_DEFAULT_SECONDS,
  )
  const [publishDelaySeconds, setPublishDelaySeconds] = useState(
    PUBLISH_DELAY_DEFAULT_SECONDS,
  )
  const [externalProfiles, setExternalProfiles] = useState(
    EXTERNAL_PROFILES_DEFAULT,
  )
  const [autoSelfBind, setAutoSelfBind] = useState(true)
  const [appMode, setAppMode] = useState<AppMode>(DEFAULT_APP_MODE)
  const [syncStatus, setSyncStatus] = useState<WotSyncStatus>({ state: 'idle' })
  const [message, setMessage] = useState('')
  const pollRef = useRef<number | undefined>(undefined)

  const refreshStatus = useCallback(async () => {
    try {
      const status = await axRequest<WotSyncStatus>({
        type: 'GET_WOT_SYNC_STATUS',
        version: BACKGROUND_API_VERSION,
      })
      setSyncStatus(status)
      return status
    } catch {
      return undefined
    }
  }, [])

  const startPoll = useCallback(() => {
    if (pollRef.current !== undefined) clearInterval(pollRef.current)
    pollRef.current = setInterval(() => {
      void refreshStatus().then((next) => {
        if (next && !isLiveState(next)) {
          if (pollRef.current !== undefined) clearInterval(pollRef.current)
          pollRef.current = undefined
        }
      })
    }, SYNC_POLL_MS)
  }, [refreshStatus])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [
          interval,
          mode,
          nextStrategy,
          profiles,
          selfBind,
          timelineRefresh,
          publishDelay,
        ] = await Promise.all([
          axRequest<{ intervalMinutes: number }>({
            type: 'GET_WOT_SYNC_INTERVAL',
            version: BACKGROUND_API_VERSION,
          }),
          axRequest<{ mode: AppMode }>({
            type: 'GET_APP_MODE',
            version: BACKGROUND_API_VERSION,
          }),
          axRequest<{ strategy: SyncStrategy }>({
            type: 'GET_SYNC_STRATEGY',
            version: BACKGROUND_API_VERSION,
          }),
          axRequest<{ enabled: boolean }>({
            type: 'GET_EXTERNAL_PROFILES',
            version: BACKGROUND_API_VERSION,
          }),
          axRequest<{ enabled: boolean }>({
            type: 'GET_AUTO_SELF_BIND',
            version: BACKGROUND_API_VERSION,
          }),
          axRequest<{ seconds: number }>({
            type: 'GET_TIMELINE_REFRESH',
            version: BACKGROUND_API_VERSION,
          }),
          axRequest<{ seconds: number }>({
            type: 'GET_PUBLISH_DELAY',
            version: BACKGROUND_API_VERSION,
          }),
        ])
        if (cancelled) return
        setIntervalMinutes(interval.intervalMinutes)
        setTimelineRefreshSeconds(timelineRefresh.seconds)
        setPublishDelaySeconds(publishDelay.seconds)
        setAppMode(mode.mode)
        setStrategy(nextStrategy.strategy)
        setExternalProfiles(profiles.enabled)
        setAutoSelfBind(selfBind.enabled)
      } catch {
        /* keep defaults */
      }
      if (cancelled) return
      const status = await refreshStatus()
      if (!cancelled && status && isLiveState(status)) startPoll()
    })()
    return () => {
      cancelled = true
      if (pollRef.current !== undefined) clearInterval(pollRef.current)
    }
  }, [refreshStatus, startPoll])

  const commitStrategy = (value: string) => {
    const prev = strategy
    const next = value as SyncStrategy
    setStrategy(next)
    void axRequest<{ strategy: SyncStrategy }>({
      type: 'SET_SYNC_STRATEGY',
      version: BACKGROUND_API_VERSION,
      strategy: next,
    })
      .then((result) => {
        setStrategy(result.strategy)
        return refreshStatus()
      })
      .then((status) => {
        if (status && isLiveState(status)) startPoll()
      })
      .catch((error: unknown) => {
        setStrategy(prev)
        setMessage(error instanceof Error ? error.message : String(error))
      })
  }

  const commitInterval = (value: string) => {
    const next = Number(value)
    const prev = intervalMinutes
    setIntervalMinutes(next)
    void axRequest<{ intervalMinutes: number }>({
      type: 'SET_WOT_SYNC_INTERVAL',
      version: BACKGROUND_API_VERSION,
      intervalMinutes: next,
    })
      .then((result) => setIntervalMinutes(result.intervalMinutes))
      .catch((error: unknown) => {
        setIntervalMinutes(prev)
        setMessage(error instanceof Error ? error.message : String(error))
      })
  }

  const commitExternalProfiles = (enabled: boolean) => {
    setExternalProfiles(enabled)
    void axRequest<{ enabled: boolean }>({
      type: 'SET_EXTERNAL_PROFILES',
      version: BACKGROUND_API_VERSION,
      enabled,
    }).catch((error: unknown) => {
      setExternalProfiles(!enabled)
      setMessage(error instanceof Error ? error.message : String(error))
    })
  }

  const commitAutoSelfBind = (enabled: boolean) => {
    setAutoSelfBind(enabled)
    void axRequest<{ enabled: boolean }>({
      type: 'SET_AUTO_SELF_BIND',
      version: BACKGROUND_API_VERSION,
      enabled,
    }).catch((error: unknown) => {
      setAutoSelfBind(!enabled)
      setMessage(error instanceof Error ? error.message : String(error))
    })
  }

  const demo = appMode === 'demo'
  const server = appMode === 'server'
  const relaysOff = demo || server
  const active = isLiveState(syncStatus)
  // Automatic mode is connected most of the time. That is not a sync at work.
  const busy =
    active &&
    (strategy !== 'frontier-interval' ||
      syncStatus.state === 'running' ||
      syncStatus.state === 'connecting')

  const syncNow = () => {
    if (relaysOff) return
    setMessage('')
    void axRequest<WotSyncStatus>({
      type: 'START_WOT_SYNC',
      version: BACKGROUND_API_VERSION,
    })
      .then((status) => {
        setSyncStatus(status)
        if (isLiveState(status)) startPoll()
      })
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : String(error))
      })
  }

  const stopSync = () => {
    if (relaysOff) return
    void axRequest<WotSyncStatus>({
      type: 'STOP_WOT_SYNC',
      version: BACKGROUND_API_VERSION,
    })
      .then((status) => {
        setSyncStatus(status)
        if (pollRef.current !== undefined) {
          clearInterval(pollRef.current)
          pollRef.current = undefined
        }
      })
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : String(error))
      })
  }

  const statusHint = (): string => {
    if (demo) return t('settings.dataSync.syncDemo')
    if (server) return t('settings.dataSync.serverModeInactive')
    switch (syncStatus.state) {
      case 'running':
        return t('settings.dataSync.syncing')
      case 'connecting':
        return t('settings.dataSync.connecting')
      case 'live':
        return t('settings.dataSync.live')
      case 'reconnecting':
        return t('settings.dataSync.reconnecting')
      case 'partial':
        if ('result' in syncStatus && syncStatus.finishedAt) {
          return t('settings.dataSync.partial', {
            time: formatTimeAgo(syncStatus.finishedAt),
          })
        }
        return t('settings.dataSync.livePartial')
      case 'error':
        return syncStatus.error
      case 'complete':
      case 'stopped':
      case 'idle':
        return syncStatus.state === 'complete' && syncStatus.finishedAt
          ? t('settings.dataSync.lastSync', {
              time: formatTimeAgo(syncStatus.finishedAt),
            })
          : t('settings.dataSync.lastSyncNever')
      default: {
        const _exhaustive: never = syncStatus
        return _exhaustive
      }
    }
  }

  const storedCount =
    !demo && !active && 'result' in syncStatus
      ? syncStatus.result.eventsStored
      : undefined

  return (
    <div className={styles.section}>
      {server ? (
        <p className={styles.modeWarning} role="status">
          {t('settings.dataSync.serverModeInactive')}
        </p>
      ) : null}
      <div className={styles.group}>
        <SectionLabel>{t('settings.dataSync.strategy')}</SectionLabel>
        <p className={styles.hint}>{t('settings.dataSync.strategyDesc')}</p>
        <Select
          value={strategy}
          aria-label={t('settings.dataSync.strategy')}
          onChange={(event) => commitStrategy(event.target.value)}
          options={STRATEGY_OPTIONS.map((option) => ({
            value: option.value,
            label: t(option.labelKey),
          }))}
        />
        {strategy !== 'frontier-interval' ? (
          <p className={styles.hint} role="note">
            {t('settings.dataSync.strategy.continuousHint')}
          </p>
        ) : null}
        {strategy === 'global-continuous' ? (
          <p className={styles.hint} role="note">
            {t('settings.dataSync.strategy.subscribeAllHint')}
          </p>
        ) : null}
        {'kinds' in syncStatus && Array.isArray(syncStatus.kinds) ? (
          <ul className={styles.hint}>
            {syncStatus.kinds.map((row) => (
              <li key={row.kind}>
                {t('settings.dataSync.kindStat', {
                  kind: row.kind,
                  received: row.received,
                  stored: row.stored,
                })}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className={styles.group}>
        <SectionLabel>{t('settings.dataSync.publishDelay')}</SectionLabel>
        <p className={styles.hint}>{t('settings.dataSync.publishDelayDesc')}</p>
        <Input
          type="number"
          small
          min={PUBLISH_DELAY_MIN_SECONDS}
          max={PUBLISH_DELAY_MAX_SECONDS}
          aria-label={t('settings.dataSync.publishDelay')}
          value={publishDelaySeconds}
          onChange={(event) => {
            const next = Number(event.target.value)
            if (!Number.isFinite(next)) return
            setPublishDelaySeconds(next)
          }}
          onBlur={() => {
            void axRequest<{ seconds: number }>({
              type: 'SET_PUBLISH_DELAY',
              version: BACKGROUND_API_VERSION,
              seconds: publishDelaySeconds,
            }).then((result) => setPublishDelaySeconds(result.seconds))
          }}
        />
      </div>

      <div className={styles.group}>
        <SectionLabel>{t('settings.dataSync.timelineRefresh')}</SectionLabel>
        <p className={styles.hint}>{t('settings.dataSync.timelineRefreshDesc')}</p>
        <Input
          type="number"
          small
          min={TIMELINE_REFRESH_MIN_SECONDS}
          max={TIMELINE_REFRESH_MAX_SECONDS}
          aria-label={t('settings.dataSync.timelineRefresh')}
          value={timelineRefreshSeconds}
          onChange={(event) => {
            const next = Number(event.target.value)
            if (!Number.isFinite(next)) return
            setTimelineRefreshSeconds(next)
          }}
          onBlur={() => {
            void axRequest<{ seconds: number }>({
              type: 'SET_TIMELINE_REFRESH',
              version: BACKGROUND_API_VERSION,
              seconds: timelineRefreshSeconds,
            }).then((result) => setTimelineRefreshSeconds(result.seconds))
          }}
        />
      </div>

      {strategy === 'frontier-interval' ? (
        <div className={styles.group}>
          <SectionLabel>{t('settings.dataSync.refresh')}</SectionLabel>
          <p className={styles.hint}>{t('settings.dataSync.refreshDesc')}</p>
          <Select
            value={String(intervalMinutes)}
            aria-label={t('settings.dataSync.refresh')}
            onChange={(event) => commitInterval(event.target.value)}
            options={[
              ...WOT_SYNC_INTERVAL_OPTIONS.map((minutes) => ({
                value: String(minutes),
                label: t('settings.dataSync.refreshMinutes', { count: minutes }),
              })),
              {
                value: String(WOT_SYNC_INTERVAL_PAUSED_MINUTES),
                label: t('settings.dataSync.refreshPaused'),
              },
            ]}
          />
        </div>
      ) : null}

      <div className={styles.group}>
        <SectionLabel>{t('settings.dataSync.sync')}</SectionLabel>
        <p className={styles.hint}>
          {statusHint()}
          {storedCount !== undefined
            ? ` · ${t(storedCount === 1 ? 'settings.dataSync.syncStoredOne' : 'settings.dataSync.syncStored', { count: storedCount })}`
            : ''}
        </p>
        <div className={styles.relayChips}>
          <Button onClick={syncNow} disabled={busy || relaysOff}>
            {busy && !relaysOff
              ? t('settings.dataSync.syncing')
              : t('settings.dataSync.syncNow')}
          </Button>
          {busy && !relaysOff ? (
            <Button onClick={stopSync}>{t('settings.dataSync.stop')}</Button>
          ) : null}
        </div>
      </div>

      <div className={styles.group}>
        <SectionLabel>{t('settings.dataSync.externalProfiles')}</SectionLabel>
        <p className={styles.hint}>
          {t('settings.dataSync.externalProfilesDesc')}
        </p>
        <Toggle
          checked={externalProfiles}
          onChange={commitExternalProfiles}
          aria-label={t('settings.dataSync.externalProfiles')}
        />
      </div>

      <div className={styles.group}>
        <SectionLabel>{t('settings.dataSync.autoSelfBind')}</SectionLabel>
        <p className={styles.hint}>
          {t('settings.dataSync.autoSelfBindDesc')}
        </p>
        <Toggle
          checked={autoSelfBind}
          onChange={commitAutoSelfBind}
          aria-label={t('settings.dataSync.autoSelfBind')}
        />
      </div>

      {strategy === 'global-continuous' ? null : (
        <NetworkSizeControls
          syncing={active}
          syncState={syncStatus.state}
          onSyncStarted={() => {
            void refreshStatus().then((status) => {
              if (status && isLiveState(status)) startPoll()
            })
          }}
        />
      )}

      <StorageRetentionControls />

      {message ? (
        <p className={styles.hint} role="alert">
          {message}
        </p>
      ) : null}
    </div>
  )
}
