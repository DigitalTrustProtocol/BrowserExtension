import { t } from '../i18n'
import { isDemoMode } from '../app-mode'
import {
  BACKGROUND_API_VERSION,
  type PublishResult,
} from '../../shared/contracts'
import {
  ATTENTIONX_TRUST_CONTENT_UI_LIMIT,
  sanitizeTrustContent,
} from '../../shared/trust-content'
import { openSidePanel, type PostPanelChrome } from '../open-side-panel'
import { ratingPublishContextForSubject } from '../../shared/trust-context'
import { trustDescriptor } from '../trust-helpers'
import { descriptorKey, sendMessage } from '../trust-store'
import { ratingStore } from '../rating-store'
import {
  formatRatingScore,
  starRowFill,
  summarizeRating,
  toneForRatingScore,
} from '../rating-summary'
import type { RatingQueryResult } from '../../graph'
import {
  DEFAULT_FOLLOW_TRUST_BAND,
  type FollowTrustBand,
} from '../../shared/wot-follow-trust-threshold'
import type { Target } from '../types'
import { actionIcon, notesPanelIcon, ratingStarIcon, X_FONT } from './icons'
import { closePopover, openPopover } from './popover'
import { capCardTitle } from './card-title'
import { TONE_COLORS } from './signals'
import {
  claimsForPolarity,
  labelsForScore,
  type RatingClaimPolarity,
  type RatingQuickClaim,
  type RatingQuickClaimId,
} from './rating-claims'

const STAR_SCORES = ['20', '40', '60', '80', '100'] as const

function quickLabelText(id: RatingQuickClaimId): string {
  switch (id) {
    case 'insightful':
      return t('content.rating.labelInsightful')
    case 'genuine':
      return t('content.rating.labelGenuine')
    case 'funny':
      return t('content.rating.labelFunny')
    case 'ai-slop':
      return t('content.rating.labelAiSlop')
    case 'misleading':
      return t('content.rating.labelMisleading')
    case 'spam':
      return t('content.rating.labelSpam')
    default: {
      const _exhaustive: never = id
      return _exhaustive
    }
  }
}

const POPOVER_STYLE = `
  * { box-sizing: border-box; }
  .card {
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    border-radius: 12px;
    background: #ffffff;
    color: #0f1419;
    font-family: ${X_FONT};
    font-size: 13px;
    line-height: 1.4;
    padding: 12px 12px 10px;
    min-width: 248px;
    max-width: min(300px, 85vw);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  :host-context([data-ax-color-scheme="dark"]) .card,
  .card.dark {
    background: #16181c;
    color: #e7e9ea;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .title {
    font-weight: 700;
    font-size: 14px;
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .open-panel {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    margin: 0;
    padding: 0;
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    border-radius: 999px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    display: inline-grid;
    place-items: center;
    opacity: 0.85;
  }
  .open-panel:hover { opacity: 1; }
  .open-panel:disabled { opacity: .5; cursor: default; }
  .open-panel svg { display: block; }
  .stars {
    display: flex;
    gap: 4px;
  }
  .star-btn {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: color-mix(in srgb, currentColor 8%, transparent);
    color: inherit;
    cursor: pointer;
    display: inline-grid;
    place-items: center;
  }
  .stars.tone-trust .star-btn.filled,
  .stars.tone-trust .star-btn[aria-pressed="true"] { color: ${TONE_COLORS.trust}; }
  .stars.tone-question .star-btn.filled,
  .stars.tone-question .star-btn[aria-pressed="true"] { color: ${TONE_COLORS.question}; }
  .stars.tone-misleading .star-btn.filled,
  .stars.tone-misleading .star-btn[aria-pressed="true"] { color: ${TONE_COLORS.misleading}; }
  .star-btn:disabled { opacity: .5; cursor: default; }
  .claims {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .claim-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .claim-heading {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: .02em;
    opacity: .64;
    padding: 0 2px;
  }
  .claim-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    background: transparent;
    color: inherit;
    border-radius: 8px;
    padding: 6px 10px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    text-align: left;
  }
  .claim-btn.tone-trust {
    color: ${TONE_COLORS.trust};
    border-color: color-mix(in srgb, ${TONE_COLORS.trust} 40%, transparent);
  }
  .claim-btn.tone-question {
    color: ${TONE_COLORS.question};
    border-color: color-mix(in srgb, ${TONE_COLORS.question} 40%, transparent);
  }
  .claim-btn.tone-misleading {
    color: ${TONE_COLORS.misleading};
    border-color: color-mix(in srgb, ${TONE_COLORS.misleading} 40%, transparent);
  }
  .claim-btn[aria-pressed="true"] {
    background: color-mix(in srgb, currentColor 12%, transparent);
    border-color: currentColor;
  }
  .claim-btn:disabled { opacity: .5; cursor: default; }
  .claim-stars {
    flex: 0 0 auto;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    opacity: .88;
  }
  .claim-cancel {
    margin-top: 2px;
    color: ${TONE_COLORS.misleading};
    border-color: color-mix(in srgb, ${TONE_COLORS.misleading} 28%, transparent);
    justify-content: center;
    gap: 6px;
  }
  .claim-cancel svg { flex-shrink: 0; }
  .comment {
    width: 100%;
    min-height: 56px;
    resize: vertical;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    background: transparent;
    color: inherit;
    font: inherit;
    padding: 6px 8px;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .who {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 12px;
    text-align: left;
    padding: 0;
    cursor: pointer;
    text-decoration: underline;
  }
  .who:disabled { opacity: .5; cursor: default; }
  .message {
    min-height: 1.2em;
    font-size: 12px;
    opacity: .8;
    white-space: pre-wrap;
  }
  .footnote {
    font-size: 11px;
    opacity: .64;
  }
`

function ratingFollowTrustBand(
  result: RatingQueryResult | undefined,
): FollowTrustBand {
  if (!result) return DEFAULT_FOLLOW_TRUST_BAND
  return {
    red: result.followTrustRed,
    green: result.followTrustThreshold,
  }
}

function applyStarFill(
  stars: HTMLElement,
  score: number | undefined,
  band: FollowTrustBand,
): void {
  const tone = toneForRatingScore(score === undefined ? null : score, band)
  stars.className = tone === 'neutral' ? 'stars' : `stars tone-${tone}`
  stars.querySelectorAll<HTMLButtonElement>('.star-btn').forEach((btn, index) => {
    const fill = starRowFill(score, index)
    btn.classList.toggle('filled', fill !== 'none')
    btn.setAttribute('aria-pressed', String(fill !== 'none'))
    btn.innerHTML = ratingStarIcon(fill, 16)
  })
}

export function openRatingPopover(options: {
  target: Target
  anchor: HTMLElement
  title?: string
  postChrome?: PostPanelChrome
  initialMessage?: string
  /** What the user had typed, when reopening after a failed publish. */
  initialNote?: string
  onCommitted?: () => void
}): void {
  const descriptor = trustDescriptor(options.target)
  if (descriptor === undefined) return
  const subject = descriptor.subject
  const ratingContext = ratingPublishContextForSubject(subject)
  const key = descriptorKey(descriptor)
  let hasTypedNote = () => false

  openPopover(options.anchor, (container) => {
    container.innerHTML = `<style>${POPOVER_STYLE}</style>`
    const card = document.createElement('div')
    card.className = 'card'
    container.append(card)

    let busy = false
    let message = options.initialMessage ?? ''
    let closedForCommit = false
    /** The saved note in the field. Another text there is the user's own. */
    let savedNote = ''

    function currentOwn() {
      return ratingStore.get(key)?.own
    }

    function noteEdited(): boolean {
      if (options.initialNote !== undefined) return true
      const field = card.querySelector('textarea')
      return field !== null && field.value !== savedNote
    }
    hasTypedNote = noteEdited

    function showChosenLabels(labels: readonly string[] | undefined): void {
      card.querySelectorAll<HTMLElement>('[data-claim]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(labels?.includes(btn.dataset.claim!) === true))
      })
    }

    function setMessage(next: string): void {
      message = next
      paint()
    }

    function appendClaimGroup(
      parent: HTMLElement,
      polarity: RatingClaimPolarity,
      ownLabels: string[] | undefined,
      band: FollowTrustBand,
      locked: boolean,
    ): void {
      const group = document.createElement('div')
      group.className = `claim-group ${polarity}`
      group.setAttribute('role', 'group')
      group.setAttribute(
        'aria-label',
        polarity === 'good'
          ? t('content.rating.claimsGood')
          : t('content.rating.claimsBad'),
      )

      const heading = document.createElement('div')
      heading.className = 'claim-heading'
      heading.textContent =
        polarity === 'good'
          ? t('content.rating.claimsGood')
          : t('content.rating.claimsBad')
      group.append(heading)

      for (const claim of claimsForPolarity(polarity)) {
        group.append(claimButton(claim, ownLabels, band, locked))
      }
      parent.append(group)
    }

    function claimButton(
      claim: RatingQuickClaim,
      ownLabels: string[] | undefined,
      band: FollowTrustBand,
      locked: boolean,
    ): HTMLButtonElement {
      const label = quickLabelText(claim.id)
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `claim-btn tone-${toneForRatingScore(Number(claim.score), band)}`
      btn.disabled = locked
      btn.dataset.claim = claim.id
      btn.setAttribute(
        'aria-pressed',
        String(ownLabels?.includes(claim.id) === true),
      )
      btn.setAttribute(
        'aria-label',
        `${label}, ${t(claim.stars === 1 ? 'content.rating.starNOne' : 'content.rating.starN', { n: String(claim.stars) })}`,
      )

      const name = document.createElement('span')
      name.textContent = label
      const stars = document.createElement('span')
      stars.className = 'claim-stars'
      stars.textContent = t('content.rating.claimStars', {
        n: String(claim.stars),
      })
      btn.append(name, stars)
      btn.addEventListener('click', () => {
        void commit((content) => publish(claim.score, [claim.id], content))
      })
      return btn
    }

    function paint(): void {
      const result = ratingStore.get(key)
      const band = ratingFollowTrustBand(result)
      const summary = result ? summarizeRating(result) : undefined
      const own = result?.own
      const avgLabel = summary ? formatRatingScore(summary) : undefined
      const title = capCardTitle(options.title ?? t('content.rating.title'))
      const liveComment = card.querySelector<HTMLTextAreaElement>('textarea')
      let commentDraft = liveComment?.value ?? options.initialNote ?? ''
      if (!noteEdited()) {
        savedNote = own?.content ?? ''
        commentDraft = savedNote
      }
      // Your own rating is not known yet, so its note could get lost.
      const locked = busy || (!result && ratingStore.isLoading(key))
      const root = card.getRootNode()
      const active =
        root instanceof ShadowRoot || root instanceof Document
          ? root.activeElement
          : null
      const commentFocused = liveComment != null && active === liveComment
      const commentStart = liveComment?.selectionStart
      const commentEnd = liveComment?.selectionEnd

      card.replaceChildren()
      const heading = document.createElement('div')
      heading.className = 'header'
      const titleEl = document.createElement('div')
      titleEl.className = 'title'
      titleEl.textContent = title
      const openPanel = document.createElement('button')
      openPanel.type = 'button'
      openPanel.className = 'open-panel'
      openPanel.disabled = busy
      openPanel.title = t('content.card.openPanel')
      openPanel.setAttribute('aria-label', t('content.card.openPanel'))
      openPanel.innerHTML = notesPanelIcon(16)
      openPanel.addEventListener('click', () => {
        void openSidePanel({
          subject,
          context: ratingContext,
          ...(options.postChrome ? { postChrome: options.postChrome } : {}),
        }).catch((error: unknown) => {
          setMessage(
            error instanceof Error
              ? error.message
              : t('content.rating.openPanelError'),
          )
        })
      })
      heading.append(titleEl, openPanel)
      card.append(heading)

      const textarea = document.createElement('textarea')
      textarea.className = 'comment'
      textarea.maxLength = ATTENTIONX_TRUST_CONTENT_UI_LIMIT
      textarea.placeholder = t('content.rating.commentPlaceholder')
      textarea.value = commentDraft
      textarea.disabled = busy
      card.append(textarea)
      if (commentFocused) {
        textarea.focus()
        if (commentStart != null && commentEnd != null) {
          textarea.setSelectionRange(commentStart, commentEnd)
        }
      }

      const stars = document.createElement('div')
      stars.className = 'stars'
      stars.setAttribute('role', 'group')
      stars.setAttribute('aria-label', t('content.rating.stars'))
      STAR_SCORES.forEach((score, index) => {
        const count = index + 1
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'star-btn'
        btn.disabled = locked
        btn.setAttribute(
          'aria-label',
          t(count === 1 ? 'content.rating.starNOne' : 'content.rating.starN', { n: String(count) }),
        )
        btn.addEventListener('pointerenter', () => {
          applyStarFill(stars, count * 20, band)
          showChosenLabels(labelsForScore(own?.labels, count * 20))
        })
        btn.addEventListener('click', () => {
          void commit((content) => publish(score, labelsForScore(own?.labels, count * 20), content))
        })
        stars.append(btn)
      })
      stars.addEventListener('pointerleave', () => {
        applyStarFill(stars, currentOwn()?.score, band)
        showChosenLabels(currentOwn()?.labels)
      })
      applyStarFill(stars, own?.score, band)
      card.append(stars)

      const claims = document.createElement('div')
      claims.className = 'claims'
      appendClaimGroup(claims, 'good', own?.labels, band, locked)
      appendClaimGroup(claims, 'bad', own?.labels, band, locked)
      if (own) {
        const clear = document.createElement('button')
        clear.type = 'button'
        clear.className = 'claim-btn claim-cancel'
        clear.disabled = busy
        clear.insertAdjacentHTML('afterbegin', actionIcon('delete'))
        const clearLabel = document.createElement('span')
        clearLabel.textContent = t('content.rating.clear')
        clear.append(clearLabel)
        clear.addEventListener('click', () => {
          // The saved note explains the rating, not why it is taken back.
          const edited = noteEdited()
          void commit((content) => cancelRating(edited ? content : ''))
        })
        claims.append(clear)
      }
      card.append(claims)

      const row = document.createElement('div')
      row.className = 'row'
      const who = document.createElement('button')
      who.type = 'button'
      who.className = 'who'
      who.disabled = busy
      const count = summary?.claimCount ?? 0
      who.textContent =
        avgLabel !== undefined
          ? t(count === 1 ? 'content.rating.whoRatedAvgOne' : 'content.rating.whoRatedAvg', {
              count: String(count),
              avg: avgLabel,
            })
          : t('content.rating.whoRatedEmpty')
      who.addEventListener('click', () => {
        void openSidePanel({
          subject,
          context: ratingContext,
          ...(options.postChrome ? { postChrome: options.postChrome } : {}),
        }).catch((error: unknown) => {
          setMessage(
            error instanceof Error
              ? error.message
              : t('content.rating.openPanelError'),
          )
        })
      })
      row.append(who)
      card.append(row)

      if (message) {
        const msg = document.createElement('div')
        msg.className = 'message'
        msg.textContent = message
        card.append(msg)
      }

      const footnote = document.createElement('div')
      footnote.className = 'footnote'
      footnote.textContent = isDemoMode()
        ? t('content.rating.demoNotice')
        : t('content.dialog.holdNotice')
      card.append(footnote)
    }

    function noteContent(): string {
      const textarea = card.querySelector('textarea')
      return sanitizeTrustContent(textarea?.value ?? currentOwn()?.content ?? '')
    }

    async function commit(
      action: (content: string) => Promise<void>,
    ): Promise<void> {
      if (busy || closedForCommit) return
      const content = noteContent()
      const typed = noteEdited()
        ? (card.querySelector('textarea')?.value ?? '')
        : undefined
      busy = true
      closedForCommit = true
      ratingStore.beginMutation(key)
      closePopover()
      try {
        await action(content)
        ratingStore.invalidate([key])
        await ratingStore.flushNow()
        try {
          options.onCommitted?.()
        } catch {
          /* timeline flash must not surface as a publish error */
        }
      } catch (error) {
        openRatingPopover({
          ...options,
          ...(typed !== undefined ? { initialNote: typed } : {}),
          initialMessage:
            error instanceof Error ? error.message : t('content.publishError'),
        })
      } finally {
        ratingStore.endMutation(key)
      }
    }

    async function publish(
      score: string,
      labels: string[] | undefined,
      content: string,
    ): Promise<void> {
      // Same score or claim is still a publish so the operator can change the note.
      await sendMessage<PublishResult>({
        type: 'PUBLISH_RATING_STATEMENT',
        version: BACKGROUND_API_VERSION,
        subject,
        score,
        labels: labels ?? currentOwn()?.labels ?? [],
        context: ratingContext,
        content,
        ...(options.target.twitterId
          ? { authorTwitterId: options.target.twitterId }
          : {}),
      })
    }

    async function cancelRating(content: string): Promise<void> {
      await sendMessage<PublishResult>({
        type: 'CANCEL_RATING_STATEMENT',
        version: BACKGROUND_API_VERSION,
        subject,
        context: ratingContext,
        content,
      })
    }

    const unsub = ratingStore.subscribe(key, () => {
      if (closedForCommit) return
      paint()
    })
    ratingStore.request(key, descriptor)
    paint()
    return () => unsub()
  }, () => hasTypedNote())
}
