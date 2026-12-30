import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { IconLayers, IconMerge, IconPost, IconStar } from '@assets'
import TrustPill from '@components/TrustPill/TrustPill'
import XUserBadges from '@components/XUserBadges/XUserBadges'
import { t } from '@lib/i18n.js'
import type { RatingQueryResult, TrustQueryResult } from '../../../graph'
import type { XPostRole } from '../../../shared/x-post-chrome'
import {
  xPostMediaPreviewUrl,
  xPostTime,
  type XPostDetails,
  type XPostMedia,
  type XQuotedPost,
} from '../../../shared/x-post-details'
import type { XVerifiedType } from '../../../shared/x-verified'
import { canonicalTwitterPostUrl } from '../../../shared/x-identity'
import { IdentityFace, PanelKindBadge } from './PanelKind'
import {
  formatAtHandle,
  nameTrustTone,
  postHeaderRatingView,
  resolutionOfTone,
  subjectAvatarUrl,
} from './subjectHeaderFormat'
import shared from './SubjectHeader.module.css'
import styles from './PostHeader.module.css'

export interface PostHeaderDisplay {
  displayName?: string
  handle?: string
  iconPath?: string
  verifiedType?: XVerifiedType
  affiliationBadgePath?: string
  affiliationLabel?: string
  headline?: string
  authorTwitterId?: string
  role?: XPostRole
  details?: XPostDetails
  /** Known about the author of the quoted post, besides what the post itself says. */
  quotedAuthor?: {
    displayName?: string
    handle?: string
    iconPath?: string
    trust?: TrustQueryResult | null
  }
}

const DAY_MS = 24 * 60 * 60 * 1_000

/** The time today, else the day, and the year when it is not this one. */
export function formatPostTime(time: number, now = Date.now()): string {
  const date = new Date(time)
  if (now - time < DAY_MS && now >= time) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }),
  })
}

/** "Replying to @somebody", or only that it is an answer or a quote. */
export function postContextLine(display: Pick<PostHeaderDisplay, 'role' | 'details'>): string {
  const replyTo = formatAtHandle(display.details?.replyTo)
  if (replyTo) return t('panel.post.replyingTo', { handle: replyTo })
  if (display.role === 'reply') return t('panel.subjectHeader.role.reply')
  // The card of the quoted post says it, if there is one.
  if (display.role === 'quote' && !display.details?.quoted) {
    return t('panel.subjectHeader.role.quote')
  }
  return ''
}

function Picture({ media }: { media: XPostMedia }) {
  const [failed, setFailed] = useState(false)
  // Deleted on X, or X cannot be reached.
  if (failed) return null
  return (
    <span className={styles.media}>
      <img
        src={xPostMediaPreviewUrl(media)}
        alt=""
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
      {media.kind === 'video' ? <span className={styles.play} aria-hidden="true" /> : null}
    </span>
  )
}

/** A post inside the post, as X shows it. A click opens it in the panel. */
function QuotedCard(props: {
  quoted: XQuotedPost
  author: PostHeaderDisplay['quotedAuthor']
  onOpen: () => void
}) {
  const { quoted, author } = props
  const handle = formatAtHandle(author?.handle ?? quoted.authorHandle)
  const name =
    author?.displayName?.trim() || quoted.authorName || handle || t('panel.subjectHeader.user')
  const time = quoted.postId ? xPostTime(quoted.postId) : undefined
  const picture = quoted.media?.[0]
  const content = (
    <>
      <span className={styles.quotedTop}>
        <IdentityFace
          network="x"
          src={subjectAvatarUrl(author?.iconPath)}
          name={name.replace(/^@_*/, '')}
        />
        <span
          className={styles.name}
          data-tone={author?.trust ? nameTrustTone(author.trust.resolution) : undefined}
        >
          {name}
        </span>
        <span className={styles.handle}>
          {[handle === name ? '' : handle, time === undefined ? '' : formatPostTime(time)]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <span className={styles.quotedBody}>
        {quoted.text ? (
          <span className={`${styles.text} ${styles.quotedText}`} dir="auto">
            {quoted.text}
          </span>
        ) : null}
        {picture ? <Picture key={picture.url} media={picture} /> : null}
      </span>
    </>
  )
  return quoted.postId ? (
    <button
      type="button"
      className={styles.quoted}
      title={t('panel.post.openQuoted')}
      onClick={props.onOpen}
    >
      {content}
    </button>
  ) : (
    <div className={styles.quoted}>{content}</div>
  )
}

/**
 * The panel of a post shows the post, small, like X shows one that is quoted. It has no
 * banner, no large photo, and no title: those are for people, and a post has no title.
 */
export default function PostHeader(props: {
  postId: string
  display: PostHeaderDisplay
  loading: boolean
  rating: RatingQueryResult | null
  authorTrust: TrustQueryResult | null
  /** History buttons and the word Demo. */
  bar: React.ReactNode
  onAuthor: (twitterId: string) => void
  onQuoted: (quoted: XQuotedPost) => void
  onPath: () => void
  onGraph: () => void
}) {
  const { postId, display, loading } = props
  const popupId = useId()
  const handle = formatAtHandle(display.handle)
  const name = display.displayName?.trim() || handle || t('panel.subjectHeader.user')
  const time = xPostTime(postId)
  const context = postContextLine(display)
  const quoted = display.details?.quoted
  // Before there could be several, there was one.
  const media = [display.details?.media ?? []].flat()
  // A post that was never opened on X has only its first words.
  const known = display.headline === postId || display.headline?.startsWith(postId.slice(0, 8))
    ? undefined // The number of a post without any words.
    : display.headline
  const text = display.details?.text ?? (media.length > 0 ? undefined : known)
  const [whole, setWhole] = useState(false)
  const [cut, setCut] = useState(false)
  const textRef = useRef<HTMLSpanElement>(null)
  useEffect(() => setWhole(false), [postId])
  useLayoutEffect(() => {
    const element = textRef.current
    if (!whole) setCut(element !== null && element.scrollHeight > element.clientHeight + 2)
  }, [text, whole])
  const tone = props.authorTrust ? nameTrustTone(props.authorTrust.resolution) : undefined
  const rating = loading ? undefined : postHeaderRatingView(props.rating, t)
  const authorId = display.authorTwitterId?.trim()

  const author = (
    <>
      <IdentityFace network="x" src={subjectAvatarUrl(display.iconPath)} name={name.replace(/^@_*/, '')} />
      <span className={styles.names}>
        <span className={styles.nameLine}>
          <span className={styles.name} data-tone={tone}>
            {name}
          </span>
          <XUserBadges
            size={15}
            {...(display.verifiedType ? { verifiedType: display.verifiedType } : {})}
            {...(display.affiliationBadgePath
              ? { affiliationBadgePath: display.affiliationBadgePath }
              : {})}
            {...(display.affiliationLabel
              ? { affiliationLabel: display.affiliationLabel }
              : {})}
          />
        </span>
        {handle && handle !== name ? <span className={styles.handle}>{handle}</span> : null}
      </span>
    </>
  )

  return (
    <header
      className={styles.root}
      aria-label={[t('panel.role.post'), name, text].filter(Boolean).join(', ')}
      aria-busy={loading}
    >
      {props.bar}
      <PanelKindBadge kind="post" />
      <article className={styles.card}>
        <div className={styles.top}>
          {authorId && /^\d+$/.test(authorId) ? (
            <button
              type="button"
              className={styles.author}
              title={t('panel.post.openAuthor', { name })}
              onClick={() => props.onAuthor(authorId)}
            >
              {author}
            </button>
          ) : (
            <span className={styles.author}>{author}</span>
          )}
          {time === undefined ? null : (
            <time
              className={styles.time}
              dateTime={new Date(time).toISOString()}
              title={new Date(time).toLocaleString()}
            >
              {formatPostTime(time)}
            </time>
          )}
        </div>
        <a
          className={styles.body}
          href={canonicalTwitterPostUrl(postId)}
          target="_blank"
          rel="noreferrer"
          title={t('panel.post.openOnX')}
        >
          {context ? <span className={styles.context}>{context}</span> : null}
          {loading && !text && media.length === 0 ? (
            <span className={`${shared.subtitleSkeleton} ${shared.pulse}`} />
          ) : text ? (
            <span
              ref={textRef}
              className={`${styles.text} ${whole ? styles.whole : ''}`}
              dir="auto"
            >
              {text}
            </span>
          ) : null}
          {media.length > 0 ? (
            <span className={styles.gallery} data-count={media.length}>
              {media.map((item) => (
                <Picture key={item.url} media={item} />
              ))}
            </span>
          ) : null}
        </a>
        {quoted ? (
          <QuotedCard
            quoted={quoted}
            author={display.quotedAuthor}
            onOpen={() => props.onQuoted(quoted)}
          />
        ) : null}
        <div className={styles.more}>
          {cut || whole ? (
            <button
              type="button"
              className={styles.open}
              aria-expanded={whole}
              onClick={() => setWhole(!whole)}
            >
              {t(whole ? 'panel.post.showLess' : 'panel.post.showMore')}
            </button>
          ) : null}
          <a
            className={styles.open}
            href={canonicalTwitterPostUrl(postId)}
            target="_blank"
            rel="noreferrer"
          >
            <IconPost size={13} aria-hidden="true" />
            {t('panel.post.openOnX')}
          </a>
        </div>
      </article>
      <div className={styles.foot}>
        {rating ? (
          <span
            className={`${shared.scoreWrap} ${styles.rating}`}
            {...(rating.popup ? { tabIndex: 0, 'aria-describedby': popupId } : {})}
          >
            <TrustPill large resolution={resolutionOfTone(rating.tone)}>
              {rating.label}
              <span className={shared.scoreStars}>
                {rating.stars}
                <IconStar size={14} />
              </span>
            </TrustPill>
            {rating.popup ? (
              <span id={popupId} className={shared.scoreBoard} role="tooltip">
                {rating.popup}
              </span>
            ) : null}
          </span>
        ) : loading ? null : (
          <TrustPill large>{t('panel.post.notRated')}</TrustPill>
        )}
        <div className={shared.graphActions}>
          <button type="button" className={shared.graphAction} onClick={props.onPath}>
            <IconMerge size={14} aria-hidden="true" />
            <span>{t('panel.path')}</span>
          </button>
          <button type="button" className={shared.graphAction} onClick={props.onGraph}>
            <IconLayers size={14} aria-hidden="true" />
            <span>{t('panel.graph')}</span>
          </button>
        </div>
      </div>
    </header>
  )
}
