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
import { viewOthers } from '../others'
import { ratingPublishContextForSubject } from '../../shared/trust-context'
import { trustDescriptor } from '../trust-helpers'
import { descriptorKey, sendMessage } from '../trust-store'
import { ratingStore } from '../rating-store'
import {
  starRowFill,
  toneForRatingScore,
} from '../rating-summary'
import type { RatingQueryResult } from '../../graph'
import {
  DEFAULT_FOLLOW_TRUST_BAND,
  type FollowTrustBand,
} from '../../shared/wot-follow-trust-threshold'
import type { Target } from '../types'
import { actionIcon, ratingStarIcon } from './icons'
import { closePopover, openPopover, popoverGrew } from './popover'
import { capCardTitle } from './card-title'
import { TONE_COLORS } from './signals'
import { ratingCardCss, ratingHeader } from './rating-card'
import {
  claimsForPolarity,
  labelsForScore,
  quickLabelText,
  type RatingClaimPolarity,
  type RatingQuickClaim,
} from './rating-claims'
import { createSaysList, saysOfOthers, saysOfRating } from './says-list'

const STAR_SCORES = ['20', '40', '60', '80', '100'] as const

const popoverStyle = (): string => `
  ${ratingCardCss()}
  .divider {
    height: 0;
    border-top: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  }
  .yours {
    display: flex;
    gap: 6px;
    min-width: 0;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: .02em;
    opacity: .64;
  }
  .yours .post {
    min-width: 0;
    font-weight: 400;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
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
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .claim-group {
    display: flex;
    min-width: 0;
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
    gap: 6px;
    width: 100%;
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    background: transparent;
    color: inherit;
    border-radius: 8px;
    padding: 6px 8px;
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
    grid-column: 1 / -1;
    color: ${TONE_COLORS.misleading};
    border-color: color-mix(in srgb, ${TONE_COLORS.misleading} 28%, transparent);
    justify-content: center;
    gap: 6px;
  }
  .claim-cancel svg { flex-shrink: 0; }
  .comment {
    width: 100%;
    min-height: 46px;
    resize: vertical;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    background: transparent;
    color: inherit;
    font: inherit;
    padding: 6px 8px;
  }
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
    container.innerHTML = `<style>${popoverStyle()}</style>`
    const card = document.createElement('div')
    card.className = 'card'
    container.append(card)

    let busy = false
    let message = options.initialMessage ?? ''
    let closedForCommit = false
    /** The saved note in the field. Another text there is the user's own. */
    let savedNote = ''
    /** What the others said. Your own note is in the field. */
    const others = createSaysList({ onSeeAll: openPanel, onError: setMessage })
    const divider = document.createElement('div')
    divider.className = 'divider'
    const othersView = viewOthers(descriptor, (first) => {
      if (closedForCommit) return
      paintOthers(ratingStore.get(key))
      if (first) popoverGrew()
    })

    function paintOthers(result: RatingQueryResult | undefined): void {
      others.set(
        saysOfRating(result).filter((row) => !row.own),
        saysOfOthers(othersView.get(), result),
        othersView.get()?.more,
      )
      divider.hidden = others.host.hidden
    }

    function openPanel(): void {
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
    }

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
      const label = quickLabelText(claim.id) ?? claim.id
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
      const own = result?.own
      const rated = (result?.claims.length ?? 0) > 0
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
      card.append(
        ratingHeader({ result, title, disabled: busy, onOpenPanel: openPanel }),
      )
      if (rated) {
        othersView.refresh()
        paintOthers(result)
        const yours = document.createElement('div')
        yours.className = 'yours'
        const yoursText = document.createElement('span')
        yoursText.textContent = t('content.rating.yours')
        const post = document.createElement('span')
        post.className = 'post'
        post.textContent = title
        yours.append(yoursText, post)
        card.append(others.host, divider, yours)
      }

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
    return () => {
      unsub()
      othersView.stop()
      others.destroy()
    }
  }, () => hasTypedNote())
}
