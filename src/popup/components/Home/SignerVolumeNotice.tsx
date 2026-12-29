import { useEffect, useState } from 'react'
import { IconWarning } from '@assets'
import Button from '@components/Button/Button'
import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
} from '../../../shared/contracts'
import {
  NEWEST_PER_KIND,
  type SignerVolume,
  type SignerVolumeKeep,
} from '../../../shared/signer-volume'
import { subscribeStateTopic } from '../../../shared/state-topics'
import styles from './SignerVolumeNotice.module.css'

/** Every new claim reports a change. Counting that often helps nobody. */
const REFRESH_DELAY_MS = 2_000
const LIST_LENGTH = 3

async function request(message: ExtensionRequest): Promise<SignerVolume[]> {
  const response = (await chrome.runtime.sendMessage(
    message,
  )) as ExtensionResponse<SignerVolume[]>
  if (!response.ok) throw new Error(response.error)
  return Array.isArray(response.data) ? response.data : []
}

function useSignerVolumes(pubkey?: string) {
  const [volumes, setVolumes] = useState<SignerVolume[]>([])
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () => {
      timer = undefined
      void request({
        type: 'GET_SIGNER_VOLUMES',
        version: BACKGROUND_API_VERSION,
        ...(pubkey ? { pubkey } : {}),
      })
        .then((next) => {
          if (!cancelled) setVolumes(next)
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
  }, [pubkey])
  return [volumes, setVolumes] as const
}

const number = (value: number) => value.toLocaleString()

/**
 * What is known about someone who publishes unusually much, and the choices.
 * With `onOpen` it only leads to the panel that has them.
 */
export function SignerVolumeNotice(props: {
  pubkey: string
  onDistrust?: () => void
  onOpen?: () => void
}) {
  const [volumes, setVolumes] = useSignerVolumes(props.pubkey)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const volume = volumes[0]
  if (!volume || (props.onOpen && !volume.ask)) return null

  // What was left out is not counted either.
  const limited = volume.atLimit && volume.keep !== 'all'

  const keep = (choice: SignerVolumeKeep) => {
    setBusy(true)
    setError('')
    void request({
      type: 'SET_SIGNER_VOLUME',
      version: BACKGROUND_API_VERSION,
      pubkey: props.pubkey,
      keep: choice,
    })
      .then(setVolumes)
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      )
      .finally(() => setBusy(false))
  }
  const keepButton = (choice: SignerVolumeKeep) => (
    <Button
      small
      variant="secondary"
      disabled={busy}
      onClick={() => keep(choice)}
    >
      {t(choice === 'all' ? 'panel.volume.keepAll' : 'panel.volume.keepNewest')}
    </Button>
  )
  const failure = error ? (
    <p className={styles.text} role="alert">
      {error}
    </p>
  ) : null

  if (!volume.ask) {
    return (
      <section className={styles.notice}>
        <p className={styles.muted}>
          {volume.keep === 'all'
            ? t('panel.volume.keepsAll')
            : t('panel.volume.keepsNewest', { max: number(NEWEST_PER_KIND) })}
        </p>
        <div className={styles.actions}>
          {keepButton(volume.keep === 'all' ? 'newest' : 'all')}
        </div>
        {failure}
      </section>
    )
  }

  return (
    <section className={styles.notice} aria-label={t('panel.volume.title')}>
      <h3 className={styles.title}>
        <IconWarning size={14} aria-hidden="true" />
        {t('panel.volume.title')}
      </h3>
      {volume.inOneDay > 0 ? (
        <p className={styles.text}>
          {t(
            volume.basis === 'arrived'
              ? 'panel.volume.arrived'
              : limited
                ? 'panel.volume.datedAtLeast'
                : 'panel.volume.dated',
            { count: number(volume.inOneDay) },
          )}
        </p>
      ) : null}
      {limited ? (
        <p className={styles.text}>
          {t('panel.volume.limit', { max: number(NEWEST_PER_KIND) })}
        </p>
      ) : null}
      <p className={styles.text}>
        {volume.through
          ? t('panel.volume.through', { name: volume.through })
          : t('panel.volume.direct')}
      </p>
      <p className={styles.muted}>{t('panel.volume.neutral')}</p>
      <div className={styles.actions}>
        {props.onOpen ? (
          <Button small variant="secondary" onClick={props.onOpen}>
            {t('panel.volume.open')}
          </Button>
        ) : (
          <>
            {keepButton('all')}
            {keepButton('newest')}
            <Button
              small
              variant="secondary"
              disabled={busy}
              onClick={props.onDistrust}
            >
              {t('panel.curate.distrust')}
            </Button>
          </>
        )}
      </div>
      {failure}
    </section>
  )
}

/** On the start panel: who the user has not decided about yet. */
export function SignerVolumeList() {
  const [volumes] = useSignerVolumes()
  if (volumes.length === 0) return null
  return (
    <section className={styles.notice} aria-label={t('panel.volume.listTitle')}>
      <h3 className={styles.title}>{t('panel.volume.listTitle')}</h3>
      <ul className={styles.list}>
        {volumes.slice(0, LIST_LENGTH).map((volume) => (
          <li key={volume.pubkey}>
            <button
              type="button"
              className={styles.person}
              onClick={() => {
                void chrome.runtime
                  .sendMessage({
                    type: 'SELECT_SUBJECT',
                    version: BACKGROUND_API_VERSION,
                    subject: { type: 'p', value: volume.pubkey },
                  })
                  .catch(() => undefined)
              }}
            >
              <span>{volume.name}</span>
              <span>
                {t('panel.volume.listCount', { count: number(volume.claims) })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className={styles.muted}>{t('panel.volume.listHint')}</p>
    </section>
  )
}
