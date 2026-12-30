import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  IconChevronLeft,
  IconChevronRight,
  IconLayers,
  IconNostrProfile,
  IconMerge,
  IconUndo,
  IconUser,
  IconWarning,
} from '@assets'
import XUserBadges from '@components/XUserBadges/XUserBadges'
import { t } from '@lib/i18n.js'
import { safeImageUrl } from '@shared/safeUrl.js'
import {
  BACKGROUND_API_VERSION,
  type ExtensionRequest,
  type ExtensionResponse,
  type SerializableTrustSubject,
  type XPostDisplay,
} from '../../../shared/contracts'
import type { RatingQueryResult, TrustQueryResult } from '../../../graph'
import {
  formatTrustScore,
  trustWarningText,
} from '../../../shared/trust-score-format'
import { parseCanonicalTwitterSubject } from '../../../shared/x-identity'
import { canonicalTwitterProfileUrl } from '../../../shared/x-identity'
import {
  RATE_INFORMATION_CONTEXT,
} from '../../../shared/trust-context'
import {
  isUnboundPubkeySubject,
  twitterIdFromSubject,
} from '../../../shared/selected-ids'
import { useUser } from '../../../shared/hooks/useUser'
import { npubFromPubkey } from '../../../identity/x-identity-row'
import type { XPostRole } from '../../../shared/x-post-chrome'
import type { XPostDetails, XQuotedPost } from '../../../shared/x-post-details'
import type { XVerifiedType } from '../../../shared/x-verified'
import { subscribeStateTopic } from '../../../shared/state-topics.ts'
import {
  avatarFallbackLetter,
  formatSignerSubjectHeader,
  formatUserSubjectHeader,
  unidentifiedAccountHeader,
  unboundPubkeyHeader,
  nameTrustTone,
  type NameTrustTone,
  subjectAvatarUrl,
  subjectHeaderKind,
  subjectHeroPictureUrl,
  trustScoreSummaryFromQuery,
} from './subjectHeaderFormat'
import type { ImpersonateControlKind } from './impersonateControl'
import { loadKind0Chrome, type Kind0Chrome } from './kind0Chrome'
import { PanelKindBadge } from './PanelKind'
import PostHeader, { type PostHeaderDisplay } from './PostHeader'
import TrustPill from '@components/TrustPill/TrustPill'
import TrustScoreBoard from './TrustScoreBoard'
import styles from './SubjectHeader.module.css'

async function axRequest<T>(request: ExtensionRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(
    request,
  )) as ExtensionResponse<T>
  if (!response.ok) throw new Error(response.error)
  return response.data
}

interface IdentityChromeRow {
  displayName?: string
  handle?: string
  bannerPath?: string
  iconPath?: string
  verifiedType?: XVerifiedType
  affiliationBadgePath?: string
  affiliationLabel?: string
}

function identityHandle(row: IdentityChromeRow): string | undefined {
  return row.handle?.trim() || undefined
}

async function loadIdentityRow(
  twitterId: string,
): Promise<IdentityChromeRow | undefined> {
  const result = await axRequest<
    { identity?: IdentityChromeRow } | undefined
  >({
    type: 'GET_X_IDENTITY',
    version: BACKGROUND_API_VERSION,
    twitterId,
  })
  return result?.identity
}

async function loadQuotedAuthor(
  twitterId: string,
): Promise<NonNullable<PostHeaderDisplay['quotedAuthor']>> {
  const [identity, trust] = await Promise.all([
    loadIdentityRow(twitterId).catch(() => undefined),
    axRequest<TrustQueryResult>({
      type: 'QUERY_TRUST',
      version: BACKGROUND_API_VERSION,
      subject: { type: 'i', value: `user:id:${twitterId}` },
      context: RATE_INFORMATION_CONTEXT,
    }).catch(() => null),
  ])
  const { displayName, handle, iconPath } = identity ?? {}
  return {
    ...(displayName ? { displayName } : {}),
    ...(handle ? { handle } : {}),
    ...(iconPath ? { iconPath } : {}),
    trust,
  }
}

/** Opens it like a post on X, with what its card says, so it can be rated as well. */
async function openQuotedPost({ postId, ...quoted }: XQuotedPost): Promise<void> {
  if (!postId) return
  const known = await axRequest<Record<string, XPostDisplay>>({
    type: 'GET_X_POST_DISPLAYS',
    version: BACKGROUND_API_VERSION,
    postIds: [postId],
    details: true,
  })
  const { text, media, authorHandle, authorTwitterId } = quoted
  await axRequest({
    type: 'OPEN_SIDE_PANEL',
    version: BACKGROUND_API_VERSION,
    subject: { type: 'i', value: `post:id:${postId}` },
    postChrome: {
      ...(authorHandle ? { authorHandle } : {}),
      ...(authorTwitterId ? { authorTwitterId } : {}),
      ...(text ? { headline: text } : {}),
      // What was stored when it was opened itself is more.
      ...(known[postId]?.details
        ? {}
        : { details: { ...(text ? { text } : {}), ...(media ? { media } : {}) } }),
    },
  })
}

function CoverPhoto(props: {
  src: string | undefined
  loading: boolean
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const safeSrc = safeImageUrl(props.src)
  const showImg = Boolean(safeSrc) && !imgFailed

  if (showImg && safeSrc) {
    return (
      <img
        className={styles.photo}
        src={safeSrc}
        alt=""
        fetchPriority="high"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
      />
    )
  }

  return (
    <div
      className={`${styles.fallback}${props.loading ? ` ${styles.pulse}` : ''}`}
      aria-hidden="true"
    />
  )
}

function FacePhoto(props: {
  src: string | undefined
  loading: boolean
  fallback: ReactNode
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const safeSrc = safeImageUrl(props.src)
  const showImg = Boolean(safeSrc) && !imgFailed

  if (showImg && safeSrc) {
    return (
      <img
        className={styles.avatarImg}
        src={safeSrc}
        alt=""
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
      />
    )
  }

  return (
    <div
      className={`${styles.avatarFallback}${props.loading ? ` ${styles.pulse}` : ''}`}
      aria-hidden="true"
    >
      {props.loading ? null : props.fallback}
    </div>
  )
}

function underlineToneClass(tone: NameTrustTone | undefined): string {
  switch (tone) {
    case 'trust':
      return styles.titleTrust
    case 'question':
      return styles.titleQuestion
    case 'misleading':
      return styles.titleMisleading
    case undefined:
      return ''
    default: {
      const _exhaustive: never = tone
      return _exhaustive
    }
  }
}

interface DisplayChrome {
  displayName?: string
  handle?: string
  bannerPath?: string
  iconPath?: string
  verifiedType?: XVerifiedType
  affiliationBadgePath?: string
  affiliationLabel?: string
  headline?: string
  authorTwitterId?: string
  role?: XPostRole
  details?: XPostDetails
  quotedAuthor?: PostHeaderDisplay['quotedAuthor']
}

function accountProfileHref(input: {
  twitterId?: string
  handle?: string
}): string | undefined {
  const handle = input.handle?.trim()
  if (handle) {
    try {
      return canonicalTwitterProfileUrl({ handle })
    } catch {
      // Invalid stored handle — fall through to the numeric-id URL.
    }
  }
  const twitterId = input.twitterId?.trim()
  if (!twitterId) return undefined
  try {
    return canonicalTwitterProfileUrl({ twitterId })
  } catch {
    return undefined
  }
}

function impersonateControlButton(
  control: ImpersonateControlKind,
  onImpersonate: () => void,
  onRevert: () => void,
) {
  switch (control) {
    case 'hidden':
      return null
    case 'impersonate':
      return (
        <button
          type="button"
          className={styles.graphAction}
          title={t('panel.subjectHeader.impersonateHint')}
          aria-label={t('panel.subjectHeader.impersonate')}
          onClick={onImpersonate}
        >
          <IconUser size={14} aria-hidden="true" />
          <span>{t('panel.subjectHeader.impersonate')}</span>
        </button>
      )
    case 'revert':
      return (
        <button
          type="button"
          className={styles.graphAction}
          title={t('panel.subjectHeader.revertImpersonation')}
          aria-label={t('panel.subjectHeader.revertImpersonation')}
          onClick={onRevert}
        >
          <IconUndo size={14} aria-hidden="true" />
          <span>{t('panel.subjectHeader.revertImpersonation')}</span>
        </button>
      )
    default: {
      const _exhaustive: never = control
      return _exhaustive
    }
  }
}

export function SubjectHistory(props: {
  canGoBack: boolean
  canGoForward: boolean
  onGoBack: () => void
  onGoForward: () => void
}) {
  const { canGoBack, canGoForward, onGoBack, onGoForward } = props
  return (
    <div
      className={styles.history}
      role="group"
      aria-label={t('panel.subjectHeader.history')}
    >
      <button
        type="button"
        className={styles.historyBtn}
        disabled={!canGoBack}
        aria-label={t('panel.subjectHeader.historyBack')}
        onClick={onGoBack}
      >
        <IconChevronLeft size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.historyBtn}
        disabled={!canGoForward}
        aria-label={t('panel.subjectHeader.historyForward')}
        onClick={onGoForward}
      >
        <IconChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  )
}

export default function SubjectHeader(props: {
  subject: SerializableTrustSubject
  trust: TrustQueryResult | null
  rating: RatingQueryResult | null
  showHistory: boolean
  canGoBack: boolean
  canGoForward: boolean
  onGoBack: () => void
  onGoForward: () => void
  onPath: () => void
  onGraph: () => void
  demoMode: boolean
  control: ImpersonateControlKind
  onImpersonate: () => void
  onRevert: () => void
}) {
  const {
    subject,
    trust,
    rating,
    showHistory,
    canGoBack,
    canGoForward,
    onGoBack,
    onGoForward,
    onPath,
    onGraph,
    demoMode,
    control,
    onImpersonate,
    onRevert,
  } = props
  const kind = subjectHeaderKind(subject.value)
  const isSigner = subject.type === 'p'
  const twitterId = twitterIdFromSubject(subject)
  const unboundPubkey = isUnboundPubkeySubject(subject)
  const { user, loading: userLoading } = useUser(twitterId)
  const scoreBoardId = useId()
  const [loadedSubject, setLoadedSubject] = useState(subject.value)
  const [loading, setLoading] = useState(
    subject.type === 'p' || kind !== 'unknown',
  )
  const [display, setDisplay] = useState<DisplayChrome>({})
  const [authorTrust, setAuthorTrust] = useState<TrustQueryResult | null>(null)
  const [signerChrome, setSignerChrome] = useState<Kind0Chrome>({})
  const loadGen = useRef(0)

  if (subject.value !== loadedSubject) {
    setLoadedSubject(subject.value)
    setDisplay({})
    setAuthorTrust(null)
    setSignerChrome({})
    setLoading(
      subject.type === 'p' || subjectHeaderKind(subject.value) !== 'unknown',
    )
    loadGen.current += 1
  }

  const loadChrome = useCallback(async () => {
    const gen = ++loadGen.current
    const stillCurrent = (): boolean => loadGen.current === gen
    const parsed = parseCanonicalTwitterSubject(subject.value)
    if (!parsed) {
      if (subject.type === 'p') {
        setLoading(true)
        try {
          const chrome = await loadKind0Chrome(subject.value)
          if (!stillCurrent()) return
          setSignerChrome(chrome)
          setAuthorTrust(null)
          setDisplay({})
        } catch {
          if (!stillCurrent()) return
          setSignerChrome({})
        } finally {
          if (stillCurrent()) setLoading(false)
        }
        return
      }
      if (!stillCurrent()) return
      setDisplay({})
      setAuthorTrust(null)
      setSignerChrome({})
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      switch (parsed.type) {
        case 'account': {
          setAuthorTrust(null)
          setDisplay({})
          break
        }
        case 'post': {
          const displays = await axRequest<Record<string, XPostDisplay>>({
            type: 'GET_X_POST_DISPLAYS',
            version: BACKGROUND_API_VERSION,
            postIds: [parsed.postId],
            details: true,
          })
          if (!stillCurrent()) return
          const postDisplay = displays[parsed.postId]
          if (!postDisplay) {
            // Retracting the last rating may prune xPosts; keep last chrome so
            // the still-selected Post panel can be rated again.
            break
          }
          const authorTwitterId = postDisplay.authorTwitterId?.trim()
          let identity: IdentityChromeRow | undefined
          let nextAuthorTrust: TrustQueryResult | null = null
          if (authorTwitterId) {
            const [identityRow, trustResult] = await Promise.all([
              loadIdentityRow(authorTwitterId),
              axRequest<TrustQueryResult>({
                type: 'QUERY_TRUST',
                version: BACKGROUND_API_VERSION,
                subject: { type: 'i', value: `user:id:${authorTwitterId}` },
                context: RATE_INFORMATION_CONTEXT,
              }).catch(() => null),
            ])
            if (!stillCurrent()) return
            identity = identityRow
            nextAuthorTrust = trustResult
          }
          const quoted = postDisplay.details?.quoted
          const quotedAuthor = quoted?.authorTwitterId
            ? await loadQuotedAuthor(quoted.authorTwitterId)
            : undefined
          if (!stillCurrent()) return
          const handle =
            (identity ? identityHandle(identity) : undefined) ||
            postDisplay.authorHandle?.trim()
          setAuthorTrust(nextAuthorTrust)
          setDisplay({
            ...(postDisplay.headline ? { headline: postDisplay.headline } : {}),
            ...(postDisplay.details ? { details: postDisplay.details } : {}),
            ...(quotedAuthor ? { quotedAuthor } : {}),
            ...(postDisplay.role ? { role: postDisplay.role } : {}),
            ...(authorTwitterId ? { authorTwitterId } : {}),
            ...(identity?.displayName
              ? { displayName: identity.displayName }
              : {}),
            ...(handle ? { handle } : {}),
            ...(identity?.bannerPath ? { bannerPath: identity.bannerPath } : {}),
            ...(identity?.iconPath ? { iconPath: identity.iconPath } : {}),
            ...(identity?.verifiedType
              ? { verifiedType: identity.verifiedType }
              : {}),
            ...(identity?.affiliationBadgePath
              ? { affiliationBadgePath: identity.affiliationBadgePath }
              : {}),
            ...(identity?.affiliationLabel
              ? { affiliationLabel: identity.affiliationLabel }
              : {}),
          })
          break
        }
        default: {
          const _exhaustive: never = parsed
          return _exhaustive
        }
      }
    } catch {
      if (!stillCurrent()) return
      setDisplay({})
      setAuthorTrust(null)
    } finally {
      if (stillCurrent()) setLoading(false)
    }
  }, [subject.type, subject.value])

  useEffect(() => {
    void loadChrome()
  }, [loadChrome])

  useEffect(() => {
    const parsed = parseCanonicalTwitterSubject(subject.value)
    const twitterId =
      parsed?.type === 'account'
        ? parsed.twitterId
        : parsed?.type === 'post'
          ? display.authorTwitterId
          : undefined
    const stopTrustGraph = subscribeStateTopic('trustGraph', (message) => {
      if (message.scope === 'ratings') return
      void loadChrome()
    })
    // A post that is opened on X is stored first. Then its text is here.
    const stopSelected = subscribeStateTopic('selectedSubject', () => {
      if (parsed?.type === 'post') void loadChrome()
    })
    const stopIdentity = subscribeStateTopic('identity', (message) => {
      if (!twitterId || message.twitterId !== twitterId) return
      void loadChrome()
    })
    return () => {
      stopTrustGraph()
      stopSelected()
      stopIdentity()
    }
  }, [display.authorTwitterId, loadChrome, subject.value])

  const userNoun = t('panel.subjectHeader.user')
  const unknownNoun = t('panel.subjectHeader.unknown')
  const parsed = parseCanonicalTwitterSubject(subject.value)
  const accountChrome: DisplayChrome =
    kind === 'account' && user
      ? {
          ...(user.displayName ? { displayName: user.displayName } : {}),
          ...(identityHandle(user) ? { handle: identityHandle(user) } : {}),
          ...(user.bannerPath ? { bannerPath: user.bannerPath } : {}),
          ...(user.iconPath ? { iconPath: user.iconPath } : {}),
          ...(user.verifiedType ? { verifiedType: user.verifiedType } : {}),
          ...(user.affiliationBadgePath
            ? { affiliationBadgePath: user.affiliationBadgePath }
            : {}),
          ...(user.affiliationLabel
            ? { affiliationLabel: user.affiliationLabel }
            : {}),
        }
      : display
  const chromeLoading = isSigner
    ? false
    : kind === 'account'
      ? userLoading
      : loading
  const renderedDisplay = kind === 'account' ? accountChrome : display

  const signerNpub = isSigner
    ? npubFromPubkey(subject.value) ?? subject.value
    : undefined
  let title = unknownNoun
  let subtitle = ''
  let hint = ''
  let profileHref: string | undefined
  if (isSigner && signerNpub) {
    const lines = formatSignerSubjectHeader({
      npub: signerNpub,
      name: signerChrome.name,
    })
    title = lines.title
    subtitle = lines.subtitle
  } else switch (kind) {
    case 'account': {
      if (chromeLoading || parsed?.type !== 'account') {
        title = userNoun
        break
      }
      const hasChrome = Boolean(
        renderedDisplay.displayName || renderedDisplay.handle,
      )
      if (!hasChrome) {
        const unidentified = unidentifiedAccountHeader(
          parsed.twitterId,
          {
            unknownUser: t('panel.subjectHeader.unknownUser'),
            notIdentifiedYet: t('panel.subjectHeader.notIdentifiedYet'),
            profileNotIdentified: t('panel.subjectHeader.profileNotIdentified'),
          },
          trust?.resolution === 'trusted',
        )
        title = unidentified.title
        subtitle = unidentified.subtitle
        hint = unidentified.hint
        profileHref = unidentified.profileHref
        break
      }
      const lines = formatUserSubjectHeader({
        twitterId: parsed.twitterId,
        displayName: renderedDisplay.displayName,
        handle: renderedDisplay.handle,
        userNoun,
      })
      title = lines.title
      subtitle = lines.subtitle
      profileHref = accountProfileHref({
        twitterId: parsed.twitterId,
        handle: renderedDisplay.handle,
      })
      break
    }
    case 'post':
      // `PostHeader` shows it.
      break
    case 'unknown':
      if (unboundPubkey) {
        const external = unboundPubkeyHeader(
          npubFromPubkey(subject.value) ?? subject.value,
          {
            externalTrusted: t('panel.subjectHeader.externalTrusted'),
            notIdentifiedYet: t('panel.subjectHeader.notIdentifiedYet'),
          },
        )
        title = external.title
        subtitle = external.subtitle
        hint = external.hint
        break
      }
      title = unknownNoun
      break
    default: {
      const _exhaustive: never = kind
      void _exhaustive
      title = unknownNoun
    }
  }

  const picture = chromeLoading
    ? undefined
    : subjectHeroPictureUrl(renderedDisplay.bannerPath)
  const avatar = isSigner
    ? signerChrome.picture
    : chromeLoading
      ? undefined
      : subjectAvatarUrl(renderedDisplay.iconPath)
  const isAccount = kind === 'account'
  const letter = avatarFallbackLetter(title)
  const nameTone = trust ? nameTrustTone(trust.resolution) : undefined
  const scoreSummary =
    (isAccount || isSigner) && trust && !chromeLoading
      ? trustScoreSummaryFromQuery(trust)
      : undefined
  const scoreText = scoreSummary
    ? formatTrustScore(scoreSummary, t, { empty: 'noConnection' })
    : undefined
  const warning = scoreSummary ? trustWarningText(scoreSummary, t) : undefined
  // The score popup says the same in words.
  const warningSign = warning ? (
    <IconWarning
      className={styles.warnSign}
      size={14}
      aria-hidden="true"
    />
  ) : null
  const ariaLabel = chromeLoading
    ? t('panel.subjectHeader.loading')
    : [title, subtitle, hint].filter(Boolean).join(', ')
  const titleClass = [
    styles.titleText,
    isAccount ? underlineToneClass(nameTone) : '',
  ]
    .filter(Boolean)
    .join(' ')
  const bar = (
    <div className={styles.signerBar}>
      {showHistory ? (
        <SubjectHistory
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onGoBack={onGoBack}
          onGoForward={onGoForward}
        />
      ) : null}
      {demoMode ? (
        <p className={styles.demoModeLabel} role="status">
          {t('panel.demoMode')}
        </p>
      ) : null}
    </div>
  )

  if (parsed?.type === 'post') {
    return (
      <PostHeader
        postId={parsed.postId}
        display={display}
        loading={loading}
        rating={rating}
        authorTrust={authorTrust}
        bar={bar}
        onAuthor={(author) =>
          void axRequest({
            type: 'SELECT_SUBJECT',
            version: BACKGROUND_API_VERSION,
            subject: { type: 'i', value: `user:id:${author}` },
          }).catch(() => undefined)
        }
        onQuoted={(quoted) => void openQuotedPost(quoted).catch(() => undefined)}
        onPath={onPath}
        onGraph={onGraph}
      />
    )
  }

  // Kind 0 picture and name. A cover banner would reuse the Avatar frame.
  if (isSigner) {
    const signerHasName = Boolean(signerChrome.name?.trim())
    const signerNamePending = loading && !signerHasName
    const signerNameClass = [styles.titleText, underlineToneClass(nameTone)]
      .filter(Boolean)
      .join(' ')
    const signerLabel = [
      t('panel.role.signer'),
      title,
      signerHasName ? subtitle : '',
    ]
      .filter(Boolean)
      .join(', ')
    return (
      <header
        className={`${styles.root} ${styles.signerRoot}`}
        aria-label={signerLabel}
        aria-busy={loading}
      >
        {bar}
        <PanelKindBadge kind="signer" />
        <div className={styles.signerIdentity}>
          <div className={styles.signerFace}>
            <FacePhoto
              key={avatar ?? `face:${subject.value}`}
              src={avatar}
              loading={loading}
              fallback={<IconNostrProfile />}
            />
          </div>
          <div className={styles.signerCopy}>
            <div className={styles.nameRow}>
              <div className={styles.titleCluster}>
                <h2
                  className={
                    signerHasName || signerNamePending
                      ? `${styles.title} ${styles.signerTitle}`
                      : `${styles.title} ${styles.signerKeyTitle}`
                  }
                  title={signerNamePending ? undefined : title}
                >
                  {signerNamePending ? (
                    <span
                      className={`${styles.signerNameSkeleton} ${styles.pulse}`}
                      aria-hidden="true"
                    />
                  ) : signerHasName ? (
                    <span className={signerNameClass}>{title}</span>
                  ) : (
                    <span
                      className={styles.signerNpub}
                      spellCheck={false}
                      translate="no"
                    >
                      {title}
                    </span>
                  )}
                </h2>
              </div>
              {scoreText && scoreSummary ? (
                <span
                  className={styles.scoreWrap}
                  tabIndex={0}
                  aria-describedby={scoreBoardId}
                >
                  <TrustPill large resolution={scoreSummary.resolution}>{scoreText}{warningSign}</TrustPill>
                  <span
                    id={scoreBoardId}
                    className={styles.scoreBoard}
                    role="tooltip"
                  >
                    <TrustScoreBoard summary={scoreSummary} />
                  </span>
                </span>
              ) : null}
            </div>
            {signerHasName ? (
              <p className={styles.hint}>{t('panel.role.signerHint')}</p>
            ) : null}
            {(signerHasName || signerNamePending) && subtitle ? (
              <p
                className={styles.signerNpub}
                title={subtitle}
                spellCheck={false}
                translate="no"
              >
                {subtitle}
              </p>
            ) : null}
          </div>
          <div className={styles.signerActions}>
            {control !== 'hidden' ? (
              impersonateControlButton(control, onImpersonate, onRevert)
            ) : (
              <span className={styles.actionSpacer} />
            )}
            <div className={styles.graphActions}>
              <button
                type="button"
                className={styles.graphAction}
                onClick={onPath}
              >
                <IconMerge size={14} aria-hidden="true" />
                <span>{t('panel.path')}</span>
              </button>
              <button
                type="button"
                className={styles.graphAction}
                onClick={onGraph}
              >
                <IconLayers size={14} aria-hidden="true" />
                <span>{t('panel.graph')}</span>
              </button>
            </div>
          </div>
        </div>
      </header>
    )
  }

  return (
    <header
      className={styles.root}
      aria-label={ariaLabel}
      aria-busy={chromeLoading}
    >
      <div className={isAccount ? styles.heroAccount : styles.hero}>
        {isAccount ? (
          <div className={styles.bannerClip}>
            <CoverPhoto
              key={picture ?? subject.value}
              src={picture}
              loading={loading}
            />
          </div>
        ) : (
          <CoverPhoto
            key={picture ?? subject.value}
            src={picture}
            loading={loading}
          />
        )}
        {showHistory || demoMode ? (
          <div className={styles.heroLeft}>
            {showHistory ? (
              <SubjectHistory
                canGoBack={canGoBack}
                canGoForward={canGoForward}
                onGoBack={onGoBack}
                onGoForward={onGoForward}
              />
            ) : null}
            {demoMode ? (
              <p className={styles.demoModeLabel} role="status">
                {t('panel.demoMode')}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {isAccount ? (
        <div className={styles.avatarRow}>
          <div className={styles.avatarWrap}>
            <FacePhoto
              key={avatar ?? `face:${subject.value}`}
              src={avatar}
              loading={chromeLoading}
              fallback={letter || '?'}
            />
          </div>
          <span className={styles.kindBadge}>
            <PanelKindBadge kind="avatar" />
          </span>
        </div>
      ) : null}
      <div className={isAccount ? styles.textAccount : styles.text}>
        <div className={styles.nameRow}>
          <div className={styles.titleCluster}>
            <h2 className={styles.title} title={title}>
              {isAccount && profileHref && !chromeLoading && !subtitle ? (
                <a
                  className={`${titleClass} ${styles.titleProfileLink}`}
                  href={profileHref}
                  target="_blank"
                  rel="noreferrer"
                >
                  {title}
                </a>
              ) : (
                <span className={titleClass}>{title}</span>
              )}
              <XUserBadges
                size={20}
                {...(isAccount && renderedDisplay.verifiedType
                  ? { verifiedType: renderedDisplay.verifiedType }
                  : {})}
                {...(isAccount && renderedDisplay.affiliationBadgePath
                  ? {
                      affiliationBadgePath:
                        renderedDisplay.affiliationBadgePath,
                    }
                  : {})}
                {...(isAccount && renderedDisplay.affiliationLabel
                  ? { affiliationLabel: renderedDisplay.affiliationLabel }
                  : {})}
              />
            </h2>
          </div>
          {scoreText && scoreSummary ? (
            <span
              className={styles.scoreWrap}
              tabIndex={0}
              aria-describedby={scoreBoardId}
            >
              <TrustPill large resolution={scoreSummary.resolution}>{scoreText}{warningSign}</TrustPill>
              <span
                id={scoreBoardId}
                className={styles.scoreBoard}
                role="tooltip"
              >
                <TrustScoreBoard summary={scoreSummary} />
              </span>
            </span>
          ) : null}
        </div>
        {chromeLoading ? (
          <span className={`${styles.subtitleSkeleton} ${styles.pulse}`} />
        ) : isAccount && subtitle && profileHref ? (
          <a
            className={styles.profileLink}
            href={profileHref}
            target="_blank"
            rel="noreferrer"
            title={subtitle}
          >
            {subtitle}
          </a>
        ) : subtitle ? (
          <p className={styles.subtitle} title={subtitle}>
            {subtitle}
          </p>
        ) : null}
        {hint && !chromeLoading ? (
          <p className={styles.hint}>{hint}</p>
        ) : null}
        <div className={styles.actionRow}>
          {control !== 'hidden' ? (
            impersonateControlButton(control, onImpersonate, onRevert)
          ) : (
            <span className={styles.actionSpacer} />
          )}
          <div className={styles.graphActions}>
            <button
              type="button"
              className={styles.graphAction}
              onClick={onPath}
            >
              <IconMerge size={14} aria-hidden="true" />
              <span>{t('panel.path')}</span>
            </button>
            <button
              type="button"
              className={styles.graphAction}
              onClick={onGraph}
            >
              <IconLayers size={14} aria-hidden="true" />
              <span>{t('panel.graph')}</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  )
}
