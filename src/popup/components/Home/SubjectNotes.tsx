import { useCallback, useEffect, useRef, useState } from 'react'
import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
  type XIdentitiesState,
  type XIdentityDisplay,
} from '../../../shared/contracts'
import type { ViewerState } from '../../../shared/session-actor.ts'
import type { RatingQueryResult, TrustQueryResult } from '../../../graph'
import { parseXProfileHandle, parseXStatusPostId } from '../../../shared/x-status-url'
import type { SelectedSubject, SelectedSubjectSnapshot } from '../../../shared/selected-subject'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import { parseCanonicalTwitterSubject } from '../../../shared/x-identity'
import { twitterIdFromSubject } from '../../../shared/selected-ids'
import { subscribeStateTopic } from '../../../shared/state-topics.ts'
import {
  contextField,
  trustQueryContextForSubject,
} from '../../../shared/trust-context'
import {
  getPageEntityStore,
  type OutgoingTrustState,
} from '../../../shared/page-entity-store'
import { usePanelSession } from '../../context/PanelSessionContext'
import { useViewer } from '../../context/ViewerContext'
import Card from '@components/Card/Card'
import { SectionLabel, SectionHint } from '@components/SectionLabel/SectionLabel'
import BindingPanel from './BindingPanel'
import CurationActions from './CurationActions'
import { loadKind0Chrome } from './kind0Chrome'
import StatementScan from './StatementScan'
import SubjectHeader from './SubjectHeader'
import { impersonateControlState } from './impersonateControl'
import styles from './SubjectNotes.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

export type NotesPanelKind = 'avatar' | 'signer' | 'post'

/**
 * Avatar is `user:id`. Signer is a pubkey. Post stays a post.
 * `e:` and unknown `i` values are not a panel.
 */
export function notesPanelKind(
  subject: SerializableTrustSubject,
): NotesPanelKind | null {
  switch (subject.type) {
    case 'p':
      return 'signer'
    case 'e':
      return null
    case 'i': {
      const parsed = parseCanonicalTwitterSubject(subject.value)
      if (parsed?.type === 'account') return 'avatar'
      if (parsed?.type === 'post') return 'post'
      return null
    }
    default: {
      const _exhaustive: never = subject
      return _exhaustive
    }
  }
}

/** Avatar or Signer notes chrome. */
export function isUserPanelSubject(
  subject: SerializableTrustSubject,
): boolean {
  const kind = notesPanelKind(subject)
  return kind === 'avatar' || kind === 'signer'
}

/**
 * Keep the current User/Post panel when the snapshot is briefly empty
 * (home timeline after retracting a rating). The post is still selected on X.
 */
export function keepNotesSubject(
  next: SerializableTrustSubject | null,
  current: SerializableTrustSubject | null,
): SerializableTrustSubject | null {
  if (next && notesPanelKind(next)) return next
  if (current && notesPanelKind(current)) return current
  return null
}

/**
 * Intent selected wins. URL fallback + keep-previous only when selected is null.
 */
export function notesSubjectForLoad(input: {
  selected: SelectedSubject | null
  urlResolved: SerializableTrustSubject | null
  previous: SerializableTrustSubject | null
}): SerializableTrustSubject | null {
  if (input.selected?.subject) return input.selected.subject
  return keepNotesSubject(input.urlResolved, input.previous)
}

export default function SubjectNotes(props: {
  selected: SelectedSubject | null
  canGoBack: boolean
  canGoForward: boolean
  onPath: () => void
  onGraph: () => void
}) {
  const { snapshot } = usePanelSession()
  const tabUrl =
    snapshot?.site.kind === 'supported' && snapshot.site.isX
      ? snapshot.site.url
      : undefined
  const { viewer } = useViewer()
  const demoMode = snapshot?.appMode === 'demo'
  const impersonating = viewer?.origin === 'impersonation'
  const operatorTwitterId =
    snapshot?.x.kind === 'identified' ? snapshot.x.twitterId : null
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [subject, setSubject] = useState<SerializableTrustSubject | null>(null)
  const [trust, setTrust] = useState<TrustQueryResult | null>(null)
  const [rating, setRating] = useState<RatingQueryResult | null>(null)
  const [outgoing, setOutgoing] = useState<OutgoingTrustState>({
    status: 'idle',
  })
  const [bindingAvatar, setBindingAvatar] = useState<string | null>(null)
  const subjectRef = useRef(subject)
  subjectRef.current = subject

  const resolveSubject = useCallback(async (): Promise<SerializableTrustSubject | null> => {
    if (props.selected?.subject) {
      return props.selected.subject
    }

    if (!tabUrl) return null
    const postId = parseXStatusPostId(tabUrl)
    if (postId) return { type: 'i', value: `post:id:${postId}` }

    const handle = parseXProfileHandle(tabUrl)
    if (!handle) return null
    const identities = await axRequest<XIdentitiesState>({
      type: 'GET_X_IDENTITIES',
      version: BACKGROUND_API_VERSION,
      query: handle,
      limit: 20,
    })
    const match = identities.identities.find(
      (row) => row.handle.toLowerCase() === handle.toLowerCase(),
    )
    return match ? { type: 'i', value: `user:id:${match.twitterId}` } : null
  }, [props.selected, tabUrl])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const next = notesSubjectForLoad({
        selected: props.selected,
        urlResolved: await resolveSubject(),
        previous: subjectRef.current,
      })
      const kind = next ? notesPanelKind(next) : null
      if (!next || !kind) {
        setSubject(null)
        setTrust(null)
        setRating(null)
        return
      }
      setSubject(next)
      switch (kind) {
        case 'post': {
          setTrust(null)
          setRating(
            await axRequest<RatingQueryResult>({
              type: 'QUERY_RATING',
              version: BACKGROUND_API_VERSION,
              subject: next,
            }),
          )
          return
        }
        case 'avatar':
        case 'signer': {
          setRating(null)
          setTrust(
            await axRequest<TrustQueryResult>({
              type: 'QUERY_TRUST',
              version: BACKGROUND_API_VERSION,
              subject: next,
              ...contextField(trustQueryContextForSubject(next)),
            }),
          )
          return
        }
        default: {
          const _exhaustive: never = kind
          return _exhaustive
        }
      }
    } catch (err: unknown) {
      setTrust(null)
      setRating(null)
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setLoading(false)
    }
  }, [props.selected, resolveSubject])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setBindingAvatar(null)
  }, [subject?.type, subject?.value])

  useEffect(() => {
    const store = getPageEntityStore()
    const selected = props.selected
    store.prefetchSelection(selected)
    const stop = store.subscribe(() => {
      const current = subjectRef.current
      setOutgoing(
        current ? store.getOutgoing(current) : { status: 'idle' },
      )
    })
    if (subjectRef.current) {
      setOutgoing(store.getOutgoing(subjectRef.current))
    }
    return stop
  }, [props.selected])

  useEffect(() => {
    const stopTrustGraph = subscribeStateTopic('trustGraph', () => {
      void load()
    })
    const stopIdentity = subscribeStateTopic('identity', (message) => {
      const current = subjectRef.current
      if (twitterIdFromSubject(current ?? undefined) !== message.twitterId) {
        return
      }
      void load()
    })
    return () => {
      stopTrustGraph()
      stopIdentity()
    }
  }, [load])

  const selectSubject = (next: SerializableTrustSubject): void => {
    void axRequest({
      type: 'SELECT_SUBJECT',
      version: BACKGROUND_API_VERSION,
      subject: next,
    }).catch(() => undefined)
  }

  const goHistory = (direction: 'back' | 'forward'): void => {
    void axRequest<SelectedSubjectSnapshot>({
      type: 'SELECT_SUBJECT_HISTORY',
      version: BACKGROUND_API_VERSION,
      direction,
    }).catch(() => undefined)
  }

  if (!subject) {
    return (
      <div className={styles.empty}>
        <Card>
          <SectionLabel>{t('panel.notesTitle')}</SectionLabel>
          <SectionHint>{t('panel.notesNeedSubject')}</SectionHint>
        </Card>
      </div>
    )
  }

  const kind = notesPanelKind(subject)
  if (!kind) {
    return (
      <div className={styles.empty}>
        <Card>
          <SectionLabel>{t('panel.notesTitle')}</SectionLabel>
          <SectionHint>{t('panel.notesNeedSubject')}</SectionHint>
        </Card>
      </div>
    )
  }

  const waiting =
    kind === 'post' ? loading && !rating : loading && !trust
  const subjectTwitterId = twitterIdFromSubject(subject) ?? null
  const control = impersonateControlState({
    demoMode,
    panelKind: kind,
    subjectTwitterId,
    operatorTwitterId,
    impersonating,
  })
  const setViewer = (twitterId: string | null): void => {
    void axRequest<ViewerState>({
      type: 'SET_VIEWER',
      version: BACKGROUND_API_VERSION,
      twitterId,
    }).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : t('common.error'))
    })
  }

  if (bindingAvatar) {
    return (
      <div className={styles.root}>
        <BindingPanel
          subject={{ type: 'i', value: bindingAvatar }}
          operatorPubkey={viewer?.pubkey}
          operatorTwitterId={operatorTwitterId}
          onClose={() => setBindingAvatar(null)}
          onOpenSigner={(pubkey) => {
            setBindingAvatar(null)
            selectSubject({ type: 'p', value: pubkey })
          }}
          onChanged={() => void load()}
        />
      </div>
    )
  }

  return (
    <div className={styles.root}>
      <SubjectHeader
        subject={subject}
        trust={trust}
        rating={rating}
        showHistory
        canGoBack={props.canGoBack}
        canGoForward={props.canGoForward}
        onGoBack={() => goHistory('back')}
        onGoForward={() => goHistory('forward')}
        onPath={props.onPath}
        onGraph={props.onGraph}
        demoMode={demoMode}
        control={control}
        onImpersonate={() => {
          if (!subjectTwitterId) return
          setError(null)
          setViewer(subjectTwitterId)
        }}
        onRevert={() => {
          setError(null)
          setViewer(null)
        }}
      />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {waiting ? (
        <p className={styles.muted}>{t('panel.notesLoading')}</p>
      ) : null}
      {kind === 'post' && rating?.rebuilding ? (
        <p className={styles.muted} role="status">
          {t('panel.notesRebuilding')}
        </p>
      ) : null}
      <CurationActions
        panel={kind}
        subject={subject}
        trust={kind === 'post' ? null : trust}
        rating={kind === 'post' ? rating : null}
        onChanged={() => void load()}
      />
      {kind === 'signer' && outgoing.status === 'unavailable' ? (
        <p className={styles.muted}>{t('panel.notes.outgoingUnavailable')}</p>
      ) : null}
      {kind === 'avatar' && trust ? (
        <AvatarBindingList
          trust={trust}
          onOpenBinding={() => setBindingAvatar(subject.value)}
          onOpenSigner={(pubkey) =>
            selectSubject({ type: 'p', value: pubkey })
          }
        />
      ) : null}
      {kind === 'signer' && trust?.boundAvatars ? (
        <BoundAvatarList
          avatars={trust.boundAvatars}
          onOpenAvatar={(avatar) => selectSubject({ type: 'i', value: avatar })}
          onOpenBinding={(avatar) => setBindingAvatar(avatar)}
        />
      ) : null}
      {kind !== 'post' && trust ? (
        <StatementScan
          variant="users"
          trust={trust}
          outgoing={kind === 'signer'}
        />
      ) : null}
      {kind === 'post' && rating ? (
        <StatementScan variant="ratings" rating={rating} />
      ) : null}
    </div>
  )
}

function twitterIdOfAvatar(avatar: string): string | undefined {
  const parsed = parseCanonicalTwitterSubject(avatar)
  return parsed?.type === 'account' ? parsed.twitterId : undefined
}

function AvatarBindingList(props: {
  trust: TrustQueryResult
  onOpenBinding: () => void
  onOpenSigner: (pubkey: string) => void
}) {
  const signer = props.trust.resolvedSigner
  const [name, setName] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!signer) {
      setName(undefined)
      return
    }
    let cancelled = false
    void loadKind0Chrome(signer)
      .then((chrome) => {
        if (!cancelled) setName(chrome.name)
      })
      .catch(() => {
        if (!cancelled) setName(undefined)
      })
    return () => {
      cancelled = true
    }
  }, [signer])
  if (!signer) {
    return (
      <Card>
        <SectionLabel>{t('panel.binding.title')}</SectionLabel>
        <button type="button" className={styles.rowButton} onClick={props.onOpenBinding}>
          {t('panel.binding.title')}
        </button>
      </Card>
    )
  }
  const label = name || (npubFromPubkey(signer) ?? signer)
  return (
    <Card>
      <SectionLabel>{t('panel.role.signer')}</SectionLabel>
      <button type="button" className={styles.rowButton} onClick={props.onOpenBinding}>
        <span>{label}</span>
        <span className={styles.muted}>{npubFromPubkey(signer) ?? signer}</span>
      </button>
      <button
        type="button"
        className={styles.rowButton}
        onClick={() => props.onOpenSigner(signer)}
      >
        {t('panel.binding.openSigner')}
      </button>
    </Card>
  )
}

function BoundAvatarList(props: {
  avatars: readonly string[]
  onOpenAvatar: (avatar: string) => void
  onOpenBinding: (avatar: string) => void
}) {
  const [displays, setDisplays] = useState<Record<string, XIdentityDisplay>>({})
  const avatarKey = props.avatars.join('\n')
  useEffect(() => {
    const ids = avatarKey
      .split('\n')
      .map((avatar) => twitterIdOfAvatar(avatar))
      .filter((id): id is string => Boolean(id))
    if (ids.length === 0) return
    let cancelled = false
    void axRequest<Record<string, XIdentityDisplay>>({
      type: 'GET_X_IDENTITY_DISPLAYS',
      version: BACKGROUND_API_VERSION,
      twitterIds: ids,
    })
      .then((rows) => {
        if (!cancelled) setDisplays(rows)
      })
      .catch(() => {
        if (!cancelled) setDisplays({})
      })
    return () => {
      cancelled = true
    }
  }, [avatarKey])
  return (
    <Card>
      <SectionLabel>{t('panel.binding.boundAvatars')}</SectionLabel>
      <ul className={styles.rows}>
        {props.avatars.map((avatar) => {
          const twitterId = twitterIdOfAvatar(avatar)
          const display = twitterId ? displays[twitterId] : undefined
          const title =
            display?.displayName?.trim() ||
            (display?.handle ? `@${display.handle.replace(/^@+/u, '')}` : avatar)
          return (
            <li key={avatar}>
              <button
                type="button"
                className={styles.rowButton}
                onClick={() => props.onOpenAvatar(avatar)}
              >
                {title}
              </button>
              <button
                type="button"
                className={styles.rowButton}
                onClick={() => props.onOpenBinding(avatar)}
              >
                {t('panel.binding.title')}
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
