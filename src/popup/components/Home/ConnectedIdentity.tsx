import { useEffect, useState, type ReactNode } from 'react'
import { IconChevronRight, IconShieldCheck } from '@assets'
import { t } from '@lib/i18n.js'
import type {
  BindingQueryResult,
  SignerBindingAvatar,
  SignerBindingsQueryResult,
} from '../../../graph'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
  type XIdentityDisplay,
} from '../../../shared/contracts'
import { subscribeStateTopic } from '../../../shared/state-topics'
import { connectionFor, connectionNote } from './connection-state'
import { loadKind0Chrome, type Kind0Chrome } from './kind0Chrome'
import { IdentityFace } from './PanelKind'
import { currentHeroPubkey, signerHeroLabel } from './signer-hero'
import { signerBindingNote, xIdentityToAuthorDisplay } from './StatementScan'
import styles from './ConnectedIdentity.module.css'

const COLLAPSED_ROWS = 3
/** A sync reports many changes in a row. */
const REFRESH_DELAY_MS = 1_000

/** Another number after new statements: they can change who belongs to whom. */
function useGraphChange(): number {
  const [change, setChange] = useState(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = subscribeStateTopic('trustGraph', (message) => {
      if (message.scope === 'ratings') return
      timer ??= setTimeout(() => {
        timer = undefined
        setChange((count) => count + 1)
      }, REFRESH_DELAY_MS)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [])
  return change
}

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

function ConnectedRow(props: {
  face: ReactNode
  name: string
  detail?: string
  note: string
  /** Both sides confirm it. */
  verified?: boolean
  onOpen: () => void
}) {
  return (
    <button type="button" className={styles.row} onClick={props.onOpen}>
      {props.face}
      <span className={styles.copy}>
        <span className={styles.name}>{props.name}</span>
        {props.detail ? (
          <span className={styles.detail}>{props.detail}</span>
        ) : null}
      </span>
      {props.note ? (
        <span
          className={
            props.verified ? `${styles.note} ${styles.verified}` : styles.note
          }
        >
          {props.verified ? (
            <IconShieldCheck size={16} aria-hidden="true" />
          ) : null}
          {props.note}
        </span>
      ) : null}
      <IconChevronRight size={16} aria-hidden="true" />
    </button>
  )
}

/** X user panel: the Nostr user in use. The row opens the Binding panel. */
export function ConnectedOnNostr(props: {
  subject: SerializableTrustSubject
  viewerPubkey?: string
  onOpenBinding: (signer: string) => void
}) {
  const subjectKey = `${props.subject.type}:${props.subject.value}`
  const graphChange = useGraphChange()
  const [loaded, setLoaded] = useState<{
    key: string
    binding: BindingQueryResult | null
    chrome: Kind0Chrome
    failed?: boolean
  } | null>(null)

  useEffect(() => {
    let cancelled = false
    void axRequest<BindingQueryResult>({
      type: 'QUERY_BINDING',
      version: BACKGROUND_API_VERSION,
      subject: props.subject,
    })
      .then(async (binding) => {
        const pubkey = currentHeroPubkey(binding)
        const chrome = pubkey
          ? await loadKind0Chrome(pubkey).catch(() => ({}))
          : {}
        if (!cancelled) setLoaded({ key: subjectKey, binding, chrome })
      })
      .catch(() => {
        if (!cancelled) {
          setLoaded({
            key: subjectKey,
            binding: null,
            chrome: {},
            failed: true,
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [props.subject, props.viewerPubkey, subjectKey, graphChange])

  if (loaded?.key !== subjectKey) return null
  if (loaded.failed) {
    return (
      <section className={`${styles.block} ${styles.nostr}`}>
        <h3 className={styles.title}>{t('panel.connected.onNostr')}</h3>
        <p className={styles.empty} role="alert">
          {t('panel.loadFailed')}
        </p>
      </section>
    )
  }
  const signer = currentHeroPubkey(loaded.binding)
  const connection = connectionFor(loaded.binding, signer)
  const name = signer
    ? signerHeroLabel(signer, loaded.chrome.name)
    : t(
        connection.state === 'removed'
          ? 'panel.connected.noNostrChosen'
          : 'panel.connected.noNostr',
      )
  return (
    <section className={`${styles.block} ${styles.nostr}`}>
      <h3 className={styles.title}>{t('panel.connected.onNostr')}</h3>
      <ConnectedRow
        face={
          signer ? (
            <IdentityFace
              network="nostr"
              src={loaded.chrome.picture}
              name={name}
            />
          ) : (
            <span className={styles.noFace} aria-hidden="true" />
          )
        }
        name={name}
        note={connectionNote(connection, t)}
        verified={connection.state === 'verified'}
        onOpen={() => props.onOpenBinding(signer ?? '')}
      />
    </section>
  )
}

function avatarTwitterId(avatar: string): string {
  return avatar.startsWith('user:id:') ? avatar.slice('user:id:'.length) : ''
}

/** Nostr user panel: every X user that resolves to this key. */
export function ConnectedOnX(props: {
  subject: SerializableTrustSubject
  onOpenAvatar: (avatar: string) => void
}) {
  const subjectKey = `${props.subject.type}:${props.subject.value}`
  const graphChange = useGraphChange()
  const [expanded, setExpanded] = useState(false)
  const [loaded, setLoaded] = useState<{
    key: string
    avatars: readonly SignerBindingAvatar[]
    displays: Record<string, XIdentityDisplay>
    failed?: boolean
  } | null>(null)

  useEffect(() => {
    let cancelled = false
    void axRequest<SignerBindingsQueryResult>({
      type: 'QUERY_SIGNER_BINDINGS',
      version: BACKGROUND_API_VERSION,
      subject: props.subject,
    })
      .then(async ({ avatars }) => {
        const twitterIds = avatars
          .map((row) => avatarTwitterId(row.avatar))
          .filter((id) => id.length > 0)
        const displays =
          twitterIds.length === 0
            ? {}
            : await axRequest<Record<string, XIdentityDisplay>>({
                type: 'GET_X_IDENTITY_DISPLAYS',
                version: BACKGROUND_API_VERSION,
                twitterIds,
              }).catch(() => ({}))
        if (!cancelled) setLoaded({ key: subjectKey, avatars, displays })
      })
      .catch(() => {
        if (!cancelled) {
          setLoaded({
            key: subjectKey,
            avatars: [],
            displays: {},
            failed: true,
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [props.subject, subjectKey, graphChange])

  if (loaded?.key !== subjectKey) return null
  const rows = expanded
    ? loaded.avatars
    : loaded.avatars.slice(0, COLLAPSED_ROWS)
  return (
    <section className={styles.block}>
      <h3 className={styles.title}>{t('panel.connected.onX')}</h3>
      {loaded.failed ? (
        <p className={styles.empty} role="alert">
          {t('panel.loadFailed')}
        </p>
      ) : loaded.avatars.length === 0 ? (
        <p className={styles.empty}>{t('panel.connected.noX')}</p>
      ) : null}
      {rows.map((row) => {
        const twitterId = avatarTwitterId(row.avatar)
        const display = loaded.displays[twitterId]
        const user = display ? xIdentityToAuthorDisplay(display) : undefined
        const name = user?.name ?? twitterId
        return (
          <ConnectedRow
            key={row.avatar}
            face={<IdentityFace network="x" src={user?.picture} name={name} />}
            name={name}
            {...(user?.handle ? { detail: `@${user.handle}` } : {})}
            note={signerBindingNote(row)}
            onOpen={() => props.onOpenAvatar(row.avatar)}
          />
        )
      })}
      {!expanded && loaded.avatars.length > COLLAPSED_ROWS ? (
        <button
          type="button"
          className={styles.more}
          onClick={() => setExpanded(true)}
        >
          {t('panel.connected.showAll', { count: loaded.avatars.length })}
        </button>
      ) : null}
    </section>
  )
}
