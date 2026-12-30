import { useCallback, useEffect, useRef, useState } from 'react'
import { t } from '@lib/i18n.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
  type XIdentitiesState,
} from '../../../shared/contracts'
import type { ViewerState } from '../../../shared/session-actor.ts'
import type { RatingQueryResult, TrustQueryResult } from '../../../graph'
import { parseXProfileHandle, parseXStatusPostId } from '../../../shared/x-status-url'
import type { SelectedSubject, SelectedSubjectSnapshot } from '../../../shared/selected-subject'
import { parseCanonicalTwitterSubject } from '../../../shared/x-identity'
import { twitterIdFromSubject } from '../../../shared/selected-ids'
import { subscribeStateTopic } from '../../../shared/state-topics.ts'
import {
  contextField,
  trustQueryContextForSubject,
} from '../../../shared/trust-context'
import { getPageEntityStore } from '../../../shared/page-entity-store'
import { usePanelSession } from '../../context/PanelSessionContext'
import { useViewer } from '../../context/ViewerContext'
import Card from '@components/Card/Card'
import { SectionLabel, SectionHint } from '@components/SectionLabel/SectionLabel'
import BindingPanel from './BindingPanel'
import { ConnectedOnNostr, ConnectedOnX } from './ConnectedIdentity'
import CurationActions from './CurationActions'
import { NetworkSettlingNotice } from './NetworkSettlingNotice'
import { SignerVolumeNotice } from './SignerVolumeNotice'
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
  const [bindingFocus, setBindingFocus] = useState<{
    avatar: string
    signer: string
  } | null>(null)
  const subjectRef = useRef(subject)
  subjectRef.current = subject
  /** Only the newest load may write; a slow answer is about someone else. */
  const loadGen = useRef(0)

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
    const gen = ++loadGen.current
    const stale = (): boolean => loadGen.current !== gen
    setLoading(true)
    setError(null)
    try {
      const urlResolved = await resolveSubject()
      if (stale()) return
      const next = notesSubjectForLoad({
        selected: props.selected,
        urlResolved,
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
      const shown = subjectRef.current
      if (shown?.type !== next.type || shown.value !== next.value) {
        setTrust(null)
        setRating(null)
      }
      switch (kind) {
        case 'post': {
          setTrust(null)
          const result = await axRequest<RatingQueryResult>({
            type: 'QUERY_RATING',
            version: BACKGROUND_API_VERSION,
            subject: next,
          })
          if (!stale()) setRating(result)
          return
        }
        case 'avatar':
        case 'signer': {
          setRating(null)
          const result = await axRequest<TrustQueryResult>({
            type: 'QUERY_TRUST',
            version: BACKGROUND_API_VERSION,
            subject: next,
            ...contextField(trustQueryContextForSubject(next)),
          })
          if (!stale()) setTrust(result)
          return
        }
        default: {
          const _exhaustive: never = kind
          return _exhaustive
        }
      }
    } catch (err: unknown) {
      if (stale()) return
      setTrust(null)
      setRating(null)
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      if (!stale()) setLoading(false)
    }
  }, [props.selected, resolveSubject])

  /** For answers that come after the user has moved on to somebody else. */
  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setBindingFocus(null)
  }, [subject?.type, subject?.value])

  const [trustRequest, setTrustRequest] = useState(0)

  useEffect(() => {
    getPageEntityStore().prefetchSelection(props.selected)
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

  if (bindingFocus) {
    const leaveFor = (next: SerializableTrustSubject): void => {
      setBindingFocus(null)
      selectSubject(next)
    }
    return (
      <BindingPanel
        subject={{ type: 'i', value: bindingFocus.avatar }}
        signer={bindingFocus.signer}
        viewerPubkey={viewer?.pubkey}
        demoMode={demoMode}
        canGoForward={props.canGoForward}
        onGoBack={() => setBindingFocus(null)}
        onGoForward={() => goHistory('forward')}
        onOpenAvatar={(avatar) => leaveFor({ type: 'i', value: avatar })}
        onOpenSigner={(pubkey) => leaveFor({ type: 'p', value: pubkey })}
        onSelectSigner={(signer) =>
          setBindingFocus({ avatar: bindingFocus.avatar, signer })
        }
        onChanged={() => void loadRef.current()}
      />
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
      <NetworkSettlingNotice />
      {kind === 'signer' ? (
        <SignerVolumeNotice
          key={`volume:${subject.value}`}
          pubkey={subject.value}
          onDistrust={() => setTrustRequest((count) => count + 1)}
        />
      ) : null}
      {kind === 'avatar' && trust?.resolvedSigner ? (
        <SignerVolumeNotice
          key={`volume:${trust.resolvedSigner}`}
          pubkey={trust.resolvedSigner}
          onOpen={() =>
            selectSubject({ type: 'p', value: trust.resolvedSigner! })
          }
        />
      ) : null}
      <CurationActions
        key={`${subject.type}:${subject.value}`}
        openTrustRequest={trustRequest}
        panel={kind}
        subject={subject}
        trust={kind === 'post' ? null : trust}
        rating={kind === 'post' ? rating : null}
        onChanged={() => void loadRef.current()}
        onOpenSigner={(pubkey) => selectSubject({ type: 'p', value: pubkey })}
      />
      {kind === 'avatar' ? (
        <ConnectedOnNostr
          subject={subject}
          viewerPubkey={viewer?.pubkey}
          onOpenBinding={(signer) =>
            setBindingFocus({ avatar: subject.value, signer })
          }
        />
      ) : null}
      {kind === 'signer' ? (
        <ConnectedOnX
          subject={subject}
          onOpenAvatar={(avatar) => selectSubject({ type: 'i', value: avatar })}
        />
      ) : null}
      {kind !== 'post' && trust ? (
        <StatementScan variant="users" trust={trust} />
      ) : null}
      {kind === 'post' && rating ? (
        <StatementScan variant="ratings" rating={rating} />
      ) : null}
    </div>
  )
}

